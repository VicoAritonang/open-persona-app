package studio

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"go.vicoworks.com/open-persona/llm"
	"go.vicoworks.com/open-persona/persona"
	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

// Training stages, in order.
const (
	StageQueued     = "queued"
	StageExtracting = "extracting" // one model call per chunk
	StageAssembling = "assembling" // merging units, writing the identity core
	StageEmbedding  = "embedding"
	StageEvaluating = "evaluating"
	StagePublishing = "publishing" // pushing the draft to the registry
	StageDone       = "done"
)

// Training is one run that compiles a project into project@version.
type Training struct {
	ID               string          `json:"id"`
	ProjectID        string          `json:"project_id"`
	Version          string          `json:"version"`
	Status           string          `json:"status"` // queued, running, succeeded, failed
	Stage            string          `json:"stage"`
	ChunksTotal      int             `json:"chunks_total"`
	ChunksDone       int             `json:"chunks_done"`
	Report           json.RawMessage `json:"report,omitempty"`
	Error            string          `json:"error,omitempty"`
	PromptTokens     int64           `json:"prompt_tokens"`
	CompletionTokens int64           `json:"completion_tokens"`
	CreatedAt        time.Time       `json:"created_at"`
	StartedAt        *time.Time      `json:"started_at,omitempty"`
	UpdatedAt        time.Time       `json:"updated_at"`
	FinishedAt       *time.Time      `json:"finished_at,omitempty"`

	userID string
}

const trainingCols = `id, project_id, user_id, version, status, stage, chunks_total, chunks_done, report, coalesce(error, ''),
	prompt_tokens, completion_tokens, created_at, started_at, updated_at, finished_at`

func (s *Studio) trainingTimeout() time.Duration {
	if s.TrainingTimeout > 0 {
		return s.TrainingTimeout
	}
	return 14 * time.Minute
}

func (s *Studio) scanTraining(row pgx.Row) (*Training, error) {
	t := &Training{}
	var report []byte
	err := row.Scan(&t.ID, &t.ProjectID, &t.userID, &t.Version, &t.Status, &t.Stage, &t.ChunksTotal, &t.ChunksDone, &report, &t.Error,
		&t.PromptTokens, &t.CompletionTokens, &t.CreatedAt, &t.StartedAt, &t.UpdatedAt, &t.FinishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	if len(report) > 0 {
		t.Report = report
	}
	// A run whose worker died (killed at the time limit, a crash) never
	// records its end: report it as failed once it cannot be alive.
	switch {
	case t.Status == server.JobRunning && time.Since(t.UpdatedAt) > s.trainingTimeout()+2*time.Minute:
		t.Status, t.Error = server.JobFailed, "the training stopped responding (time limit reached?); try fewer or smaller sources"
	// Queued: waiting for a Lambda invocation, or behind other runs on this
	// host (MaxLocalTrainings); two runs' worth of waiting is the most.
	case t.Status == server.JobQueued && time.Since(t.CreatedAt) > 2*s.trainingTimeout()+2*time.Minute:
		t.Status, t.Error = server.JobFailed, "the training never started; start it again"
	}
	return t, nil
}

func (s *Studio) collectTrainings(rows pgx.Rows, err error) ([]*Training, error) {
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (*Training, error) { return s.scanTraining(row) })
	if list == nil {
		list = []*Training{}
	}
	return list, err
}

// lastTrainings maps each of u's projects (or only projectID) to its newest training.
func (s *Studio) lastTrainings(ctx context.Context, u *User, projectID string) (map[string]*Training, error) {
	list, err := s.collectTrainings(s.Registry.Pool().Query(ctx, s.q(`SELECT DISTINCT ON (project_id) `+trainingCols+`
		FROM {{schema}}.trainings WHERE user_id = $1 AND ($2 = '' OR project_id = $2) ORDER BY project_id, created_at DESC`), u.ID, projectID))
	if err != nil {
		return nil, err
	}
	m := make(map[string]*Training, len(list))
	for _, t := range list {
		m[t.ProjectID] = t
	}
	return m, nil
}

func (s *Studio) listTrainings(w http.ResponseWriter, r *http.Request, u *User) error {
	p, err := s.project(r.Context(), u, r.PathValue("id"))
	if err != nil {
		return err
	}
	list, err := s.collectTrainings(s.Registry.Pool().Query(r.Context(), s.q(`SELECT `+trainingCols+` FROM {{schema}}.trainings
		WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`), p.ID))
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]any{"trainings": list})
}

func (s *Studio) getTraining(w http.ResponseWriter, r *http.Request, u *User) error {
	t, err := s.scanTraining(s.Registry.Pool().QueryRow(r.Context(), s.q(`SELECT `+trainingCols+` FROM {{schema}}.trainings
		WHERE id = $1 AND project_id = $2 AND user_id = $3`), r.PathValue("tid"), r.PathValue("id"), u.ID))
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, t)
}

// nextVersion bumps the patch of the highest version taken, or starts at 0.1.0.
func nextVersion(taken []string) string {
	best := ""
	for _, v := range taken {
		if persona.CheckVersion(v) == nil && (best == "" || persona.CompareVersions(v, best) > 0) {
			best = v
		}
	}
	if best == "" {
		return "0.1.0"
	}
	var major, minor, patch int
	fmt.Sscanf(strings.SplitN(best, "-", 2)[0], "%d.%d.%d", &major, &minor, &patch)
	if strings.Contains(best, "-") { // 1.0.0-rc.1 -> 1.0.0
		return fmt.Sprintf("%d.%d.%d", major, minor, patch)
	}
	return fmt.Sprintf("%d.%d.%d", major, minor, patch+1)
}

func (s *Studio) startTraining(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Version string `json:"version,omitempty"`
	}
	if r.ContentLength != 0 {
		if err := decode(r, &req); err != nil {
			return err
		}
	}
	ctx := r.Context()
	// The project, the user's recent runs and the versions taken are
	// independent reads: fetch them together.
	var p *Project
	var recent []*Training
	var taken []string
	err := parallel(ctx, func(ctx context.Context) (err error) {
		p, err = s.project(ctx, u, r.PathValue("id"))
		return err
	}, func(ctx context.Context) (err error) {
		recent, err = s.collectTrainings(s.Registry.Pool().Query(ctx, s.q(`SELECT `+trainingCols+` FROM {{schema}}.trainings
			WHERE user_id = $1 AND created_at > now() - interval '1 day'`), u.ID))
		return err
	}, func(ctx context.Context) error {
		rows, err := s.Registry.Pool().Query(ctx, s.q(`SELECT version FROM {{schema}}.persona_versions WHERE persona_id = $1
			UNION SELECT version FROM {{schema}}.trainings WHERE project_id = $1 AND status <> 'failed'`), r.PathValue("id"))
		if err == nil {
			taken, err = pgx.CollectRows(rows, pgx.RowTo[string])
		}
		return err
	})
	if err != nil {
		return err
	}
	if p.Sources == 0 {
		return errorf(server.CodeInvalidArgument, "add at least one source before training")
	}
	// One run at a time per user, and a daily cap: training spends model tokens.
	perDay := s.TrainingsPerDay
	if perDay <= 0 {
		perDay = 10
	}
	if len(recent) >= perDay {
		return errorf(server.CodePermissionDenied, "you have used today's %d trainings; try again tomorrow", perDay)
	}
	for _, t := range recent {
		if t.Status == server.JobQueued || t.Status == server.JobRunning {
			return errorf(codeConflict, "a training is already running (%s@%s); wait for it to finish", t.ProjectID, t.Version)
		}
	}

	version := trimmed(req.Version)
	if version == "" {
		version = nextVersion(taken)
	}
	if err := persona.CheckVersion(version); err != nil {
		return errorf(server.CodeInvalidArgument, "%v", err)
	}
	for _, v := range taken {
		if v == version {
			return errorf(codeConflict, "version %s exists already; a version never changes, so pick a new one", version)
		}
	}

	t, err := s.scanTraining(s.Registry.Pool().QueryRow(ctx, s.q(`INSERT INTO {{schema}}.trainings (id, project_id, user_id, version, stage)
		VALUES ($1,$2,$3,$4,$5) RETURNING `+trainingCols), server.NewID("trn_"), p.ID, u.ID, version, StageQueued))
	if err != nil {
		return err
	}
	if err := s.dispatch(ctx, t.ID); err != nil {
		s.finish(context.WithoutCancel(ctx), t.ID, nil, "could not start: "+err.Error())
		return &server.Error{Code: server.CodeUnavailable, Message: "could not start the training: " + err.Error(), Err: err}
	}
	return writeJSON(w, http.StatusAccepted, t)
}

func (s *Studio) dispatch(ctx context.Context, id string) error {
	if s.Dispatch != nil {
		return s.Dispatch(ctx, id)
	}
	life := s.lifetime()
	s.runs.Add(1)
	go func() {
		defer s.runs.Done()
		// At most MaxLocalTrainings run at once on this host; the rest wait
		// here, still queued.
		select {
		case s.slots <- struct{}{}:
			defer func() { <-s.slots }()
		case <-life.Done():
			s.finish(context.Background(), id, nil, msgRestarted)
			return
		}
		if err := s.RunTraining(life, id); err != nil {
			s.logf("training %s: %v", id, err)
		}
	}()
	return nil
}

const msgRestarted = "the server restarted during the training; start it again"

// lifetime is the context local trainings run under; Shutdown cancels it.
func (s *Studio) lifetime() context.Context {
	s.lifeOnce.Do(func() {
		s.life, s.stopLife = context.WithCancel(context.Background())
		n := s.MaxLocalTrainings
		if n <= 0 {
			n = 2
		}
		s.slots = make(chan struct{}, n)
	})
	return s.life
}

// Shutdown stops the trainings running in this process (they are recorded
// as failed, so the user can start them again) and waits for them to
// record it, or for ctx.
func (s *Studio) Shutdown(ctx context.Context) error {
	s.lifetime()
	s.stopLife()
	done := make(chan struct{})
	go func() { s.runs.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Studio) finish(ctx context.Context, id string, report []byte, errMsg string) error {
	status, stage := server.JobSucceeded, StageDone
	if errMsg != "" {
		status, stage = server.JobFailed, ""
	}
	var rep any
	if len(report) > 0 {
		rep = string(report)
	}
	_, err := s.Registry.Pool().Exec(ctx, s.q(`UPDATE {{schema}}.trainings SET status = $2, stage = coalesce(nullif($3, ''), stage),
		report = coalesce($4::jsonb, report), error = nullif($5, ''), finished_at = now(), updated_at = now() WHERE id = $1`),
		id, status, stage, rep, errMsg)
	return err
}

// RunTraining runs a stored training: the goroutine a server without
// Dispatch starts, or the async invocation Dispatch triggered. A training
// that is finished, or running elsewhere, is left alone. It returns an
// error only when the outcome could not be recorded.
func (s *Studio) RunTraining(ctx context.Context, id string) error {
	t, err := s.scanTraining(s.Registry.Pool().QueryRow(ctx, s.q(`UPDATE {{schema}}.trainings
		SET status = 'running', stage = $2, started_at = now(), updated_at = now(), attempts = attempts + 1
		WHERE id = $1 AND status = 'queued' RETURNING `+trainingCols), id, StageExtracting))
	if errors.Is(err, errNotFound) {
		return nil // claimed by another invocation, or finished
	}
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, s.trainingTimeout())
	defer cancel()
	report, usage, runErr := s.train(ctx, t)
	if usage != nil {
		s.Registry.Pool().Exec(context.WithoutCancel(ctx), s.q(`UPDATE {{schema}}.trainings SET prompt_tokens = $2, completion_tokens = $3 WHERE id = $1`),
			id, usage.PromptTokens, usage.CompletionTokens)
	}
	msg := ""
	if runErr != nil {
		msg = runErr.Error()
		switch {
		case errors.Is(runErr, context.DeadlineExceeded):
			msg = fmt.Sprintf("the training took longer than %s; try fewer or smaller sources", s.trainingTimeout())
		case errors.Is(runErr, context.Canceled):
			msg = msgRestarted
		}
		s.logf("training %s (%s@%s) failed: %v", id, t.ProjectID, t.Version, runErr)
	}
	return s.finish(context.WithoutCancel(ctx), id, report, msg)
}

func (s *Studio) train(ctx context.Context, t *Training) ([]byte, *llm.Usage, error) {
	var specJSON, evalJSON []byte
	var author string
	var sources []persona.Source
	err := parallel(ctx, func(ctx context.Context) error {
		err := s.Registry.Pool().QueryRow(ctx, s.q(`SELECT p.spec, p.eval, u.name FROM {{schema}}.projects p JOIN {{schema}}.users u ON u.id = p.user_id WHERE p.id = $1`),
			t.ProjectID).Scan(&specJSON, &evalJSON, &author)
		if err != nil {
			return fmt.Errorf("load project: %w", err)
		}
		return nil
	}, func(ctx context.Context) error {
		rows, err := s.Registry.Pool().Query(ctx, s.q(`SELECT name, body FROM {{schema}}.sources WHERE project_id = $1 ORDER BY created_at`), t.ProjectID)
		if err == nil {
			sources, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (persona.Source, error) {
				var src persona.Source
				return src, row.Scan(&src.Name, &src.Text)
			})
		}
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	var spec persona.Spec
	var eval []persona.EvalCase
	if err := errors.Join(json.Unmarshal(specJSON, &spec), json.Unmarshal(evalJSON, &eval)); err != nil {
		return nil, nil, err
	}
	spec.ID, spec.Version = t.ProjectID, t.Version
	if spec.Author == "" {
		spec.Author = author
	}

	modelSpec := s.ExtractModel
	if modelSpec == "" {
		modelSpec = llm.DefaultExtractModel
	}
	var model llm.Client = s.Extractor
	if model == nil {
		if model, err = llm.New(modelSpec); err != nil {
			return nil, nil, err
		}
	}
	meter := llm.NewMeter(model)
	prog := newProgress(2*time.Second, func(stage string, total, done int) { s.storeProgress(t.ID, stage, total, done) })
	defer prog.close()
	workers := s.TrainConcurrency
	if workers <= 0 {
		workers = 8
	}
	tr := persona.Trainer{LLM: meter, Concurrency: workers, TrainModel: modelSpec, Eval: eval, Logf: prog.logf}
	if emb := s.embedder(); emb != nil {
		tr.Embedder, tr.EmbedModel = emb, s.EmbedModel
	}
	if err := os.MkdirAll(s.Dir, 0o755); err != nil {
		return nil, nil, err
	}
	out := filepath.Join(s.Dir, t.ID+persona.PackExt)
	defer os.Remove(out)
	rep, err := tr.Train(ctx, spec, sources, out)
	u := meter.Usage()
	if err != nil {
		return nil, &u, err
	}
	prog.set(StagePublishing)
	if _, _, err := s.Registry.Push(ctx, out, registry.PushOptions{Status: registry.StatusDraft, Owner: t.userID, PublishedBy: author,
		Notes: "trained in the studio"}); err != nil {
		return nil, &u, fmt.Errorf("publish draft: %w", err)
	}
	report, _ := json.Marshal(rep)
	return report, &u, nil
}

// progress turns the trainer's log lines into stage and chunk counts on the
// training row. The trainer calls logf from its extraction goroutines, so
// logf only updates the counters and nudges a writer goroutine; the writer
// stores the latest state at most once per interval and once more on
// close. A slow database never holds up extraction.
type progress struct {
	write func(stage string, total, done int)
	every time.Duration

	mu          sync.Mutex
	stage       string
	total, done int

	kick    chan struct{}
	stop    chan struct{}
	stopped chan struct{}
	once    sync.Once
}

func newProgress(every time.Duration, write func(stage string, total, done int)) *progress {
	p := &progress{write: write, every: every, kick: make(chan struct{}, 1), stop: make(chan struct{}), stopped: make(chan struct{})}
	go p.run()
	return p
}

func (p *progress) logf(format string, args ...any) {
	p.mu.Lock()
	switch {
	case strings.HasPrefix(format, "training ") && len(args) >= 4:
		p.total, _ = args[3].(int)
		p.stage = StageExtracting
	case strings.HasPrefix(format, "  chunk "):
		p.done++
		if p.total > 0 && p.done >= p.total {
			p.stage = StageAssembling
		}
	case strings.HasPrefix(format, "embedding "):
		p.stage = StageEmbedding
	case strings.HasPrefix(format, "eval: "):
		p.stage = StageEvaluating
	}
	p.mu.Unlock()
	p.nudge()
}

func (p *progress) set(stage string) {
	p.mu.Lock()
	p.stage = stage
	p.mu.Unlock()
	p.nudge()
}

func (p *progress) nudge() {
	select {
	case p.kick <- struct{}{}:
	default: // a write is already pending; it will carry this state too
	}
}

func (p *progress) snapshot() (string, int, int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.stage, p.total, p.done
}

func (p *progress) run() {
	defer close(p.stopped)
	var last [3]any
	flush := func() {
		stage, total, done := p.snapshot()
		if now := [3]any{stage, total, done}; now != last {
			last = now
			p.write(stage, total, done)
		}
	}
	for {
		select {
		case <-p.kick:
		case <-p.stop:
			flush()
			return
		}
		flush()
		select { // at most one write per interval
		case <-time.After(p.every):
		case <-p.stop:
			flush()
			return
		}
	}
}

// close writes the final state and stops the writer.
func (p *progress) close() {
	p.once.Do(func() { close(p.stop) })
	<-p.stopped
}

func (s *Studio) storeProgress(id, stage string, total, done int) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	s.Registry.Pool().Exec(ctx, s.q(`UPDATE {{schema}}.trainings SET stage = $2, chunks_total = $3, chunks_done = $4, updated_at = now() WHERE id = $1`),
		id, stage, total, done)
}
