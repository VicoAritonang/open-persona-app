package studio

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"go.vicoworks.com/open-persona/persona"
	"go.vicoworks.com/open-persona/server"
)

// Project is a persona being built. Its ID is the persona id.
type Project struct {
	ID            string             `json:"id"`
	Spec          persona.Spec       `json:"spec"`
	Eval          []persona.EvalCase `json:"eval"`
	Sources       int                `json:"sources"`
	SourceBytes   int64              `json:"source_bytes"`
	LatestVersion string             `json:"latest_version,omitempty"` // latest published
	Versions      int                `json:"versions"`
	LastTraining  *Training          `json:"last_training,omitempty"`
	CreatedAt     time.Time          `json:"created_at"`
	UpdatedAt     time.Time          `json:"updated_at"`
}

// Source is one training document of a project.
type Source struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Size      int       `json:"size_bytes"`
	Preview   string    `json:"preview,omitempty"`
	Text      string    `json:"text,omitempty"` // only when one source is fetched
	CreatedAt time.Time `json:"created_at"`
}

const projectCols = `p.id, p.spec, p.eval, p.created_at, p.updated_at,
	(SELECT count(*) FROM {{schema}}.sources s WHERE s.project_id = p.id),
	(SELECT coalesce(sum(size_bytes), 0) FROM {{schema}}.sources s WHERE s.project_id = p.id),
	coalesce((SELECT latest_version FROM {{schema}}.personas r WHERE r.id = p.id), ''),
	(SELECT count(*) FROM {{schema}}.persona_versions v WHERE v.persona_id = p.id)`

func scanProject(row pgx.Row) (*Project, error) {
	p := &Project{}
	var spec, eval []byte
	err := row.Scan(&p.ID, &spec, &eval, &p.CreatedAt, &p.UpdatedAt, &p.Sources, &p.SourceBytes, &p.LatestVersion, &p.Versions)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(spec, &p.Spec); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(eval, &p.Eval); err != nil {
		return nil, err
	}
	p.Spec.ID = p.ID
	if p.Eval == nil {
		p.Eval = []persona.EvalCase{}
	}
	return p, nil
}

// project loads a project of u; another user's project does not exist.
func (s *Studio) project(ctx context.Context, u *User, id string) (*Project, error) {
	return scanProject(s.Registry.Pool().QueryRow(ctx, s.q(`SELECT `+projectCols+` FROM {{schema}}.projects p WHERE p.id = $1 AND p.user_id = $2`), id, u.ID))
}

// cleanSpec validates a brief. ID and Version belong to the project and
// its trainings, not to the brief.
func cleanSpec(spec *persona.Spec) error {
	spec.Name, spec.Role = trimmed(spec.Name), trimmed(spec.Role)
	spec.Description, spec.Tone, spec.Language = trimmed(spec.Description), trimmed(spec.Tone), trimmed(spec.Language)
	if spec.Name == "" || spec.Role == "" {
		return errorf(server.CodeInvalidArgument, "a persona needs a name and a role")
	}
	clean := func(list []string) []string {
		var out []string
		for _, x := range list {
			if x = trimmed(x); x != "" {
				out = append(out, x)
			}
		}
		return out
	}
	spec.Expertise, spec.Boundaries = clean(spec.Expertise), clean(spec.Boundaries)
	if r := spec.Retrieve; r != nil && (r.Units < 0 || r.Units > 100 || r.Sources < -1 || r.Sources > 20) {
		return errorf(server.CodeInvalidArgument, "retrieve: units 0-100, sources -1-20")
	}
	spec.ID, spec.Version = "", ""
	return nil
}

func cleanEval(cases []persona.EvalCase) ([]persona.EvalCase, error) {
	if len(cases) > MaxEvalCases {
		return nil, errorf(server.CodeInvalidArgument, "at most %d evaluation questions", MaxEvalCases)
	}
	out := []persona.EvalCase{}
	for _, c := range cases {
		c.Q = trimmed(c.Q)
		var expect []string
		for _, e := range c.Expect {
			if e = trimmed(e); e != "" {
				expect = append(expect, e)
			}
		}
		if c.Q == "" && len(expect) == 0 {
			continue
		}
		if c.Q == "" || len(expect) == 0 {
			return nil, errorf(server.CodeInvalidArgument, "every evaluation question needs the question and at least one expected fact")
		}
		c.Expect = expect
		out = append(out, c)
	}
	return out, nil
}

func (s *Studio) listProjects(w http.ResponseWriter, r *http.Request, u *User) error {
	var list []*Project
	var last map[string]*Training
	err := parallel(r.Context(), func(ctx context.Context) error {
		rows, err := s.Registry.Pool().Query(ctx, s.q(`SELECT `+projectCols+` FROM {{schema}}.projects p WHERE p.user_id = $1 ORDER BY p.updated_at DESC`), u.ID)
		if err == nil {
			list, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (*Project, error) { return scanProject(row) })
		}
		return err
	}, func(ctx context.Context) (err error) {
		last, err = s.lastTrainings(ctx, u, "")
		return err
	})
	if err != nil {
		return err
	}
	for _, p := range list {
		p.LastTraining = last[p.ID]
	}
	if list == nil {
		list = []*Project{}
	}
	return writeJSON(w, http.StatusOK, map[string]any{"projects": list})
}

func (s *Studio) createProject(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		ID   string       `json:"id"`
		Spec persona.Spec `json:"spec"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	id := trimmed(req.ID)
	if id == "" {
		id = persona.Slug(req.Spec.Name)
	}
	if err := persona.CheckID(id); err != nil {
		return errorf(server.CodeInvalidArgument, "%v", err)
	}
	if err := cleanSpec(&req.Spec); err != nil {
		return err
	}
	ctx := r.Context()
	// A persona id is global: one already in the registry belongs to its owner.
	var owner string
	err := s.Registry.Pool().QueryRow(ctx, s.q(`SELECT owner FROM {{schema}}.personas WHERE id = $1`), id).Scan(&owner)
	if err == nil && owner != u.ID {
		return errorf(codeConflict, "the persona id %q is taken; choose another", id)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	spec, _ := json.Marshal(req.Spec)
	_, err = s.Registry.Pool().Exec(ctx, s.q(`INSERT INTO {{schema}}.projects (id, user_id, spec) VALUES ($1,$2,$3)`), id, u.ID, string(spec))
	if isUniqueViolation(err) {
		return errorf(codeConflict, "the persona id %q is taken; choose another", id)
	}
	if err != nil {
		return err
	}
	p, err := s.project(ctx, u, id)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusCreated, p)
}

func (s *Studio) getProject(w http.ResponseWriter, r *http.Request, u *User) error {
	var p *Project
	var last map[string]*Training
	err := parallel(r.Context(), func(ctx context.Context) (err error) {
		p, err = s.project(ctx, u, r.PathValue("id"))
		return err
	}, func(ctx context.Context) (err error) {
		last, err = s.lastTrainings(ctx, u, r.PathValue("id"))
		return err
	})
	if err != nil {
		return err
	}
	p.LastTraining = last[p.ID]
	return writeJSON(w, http.StatusOK, p)
}

func (s *Studio) updateProject(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Spec *persona.Spec       `json:"spec,omitempty"`
		Eval *[]persona.EvalCase `json:"eval,omitempty"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	ctx := r.Context()
	p, err := s.project(ctx, u, r.PathValue("id"))
	if err != nil {
		return err
	}
	if req.Spec != nil {
		if err := cleanSpec(req.Spec); err != nil {
			return err
		}
		p.Spec = *req.Spec
	}
	if req.Eval != nil {
		if p.Eval, err = cleanEval(*req.Eval); err != nil {
			return err
		}
	}
	p.Spec.ID = ""
	spec, _ := json.Marshal(p.Spec)
	eval, _ := json.Marshal(p.Eval)
	if _, err := s.Registry.Pool().Exec(ctx, s.q(`UPDATE {{schema}}.projects SET spec = $3, eval = $4, updated_at = now() WHERE id = $1 AND user_id = $2`),
		p.ID, u.ID, string(spec), string(eval)); err != nil {
		return err
	}
	if p, err = s.project(ctx, u, p.ID); err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, p)
}

// deleteProject removes the project, its sources and trainings. Versions
// already in the registry stay (customers may depend on them); the persona
// id stays reserved for this user.
func (s *Studio) deleteProject(w http.ResponseWriter, r *http.Request, u *User) error {
	tag, err := s.Registry.Pool().Exec(r.Context(), s.q(`DELETE FROM {{schema}}.projects WHERE id = $1 AND user_id = $2`), r.PathValue("id"), u.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errNotFound
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Studio) listSources(w http.ResponseWriter, r *http.Request, u *User) error {
	p, err := s.project(r.Context(), u, r.PathValue("id"))
	if err != nil {
		return err
	}
	rows, err := s.Registry.Pool().Query(r.Context(), s.q(`SELECT id, name, size_bytes, left(body, 280), created_at FROM {{schema}}.sources WHERE project_id = $1 ORDER BY created_at`), p.ID)
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Source, error) {
		var src Source
		err := row.Scan(&src.ID, &src.Name, &src.Size, &src.Preview, &src.CreatedAt)
		return src, err
	})
	if err != nil {
		return err
	}
	if list == nil {
		list = []Source{}
	}
	return writeJSON(w, http.StatusOK, map[string]any{"sources": list, "total_bytes": p.SourceBytes, "max_bytes": MaxProjectBytes})
}

func (s *Studio) addSource(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Name string `json:"name"`
		Text string `json:"text"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	ctx := r.Context()
	p, err := s.project(ctx, u, r.PathValue("id"))
	if err != nil {
		return err
	}
	name := trimmed(req.Name)
	text := strings.ReplaceAll(req.Text, "\r\n", "\n")
	switch {
	case name == "" || len(name) > 200:
		return errorf(server.CodeInvalidArgument, "a source needs a name (up to 200 characters)")
	case trimmed(text) == "":
		return errorf(server.CodeInvalidArgument, "the source is empty")
	case !utf8.ValidString(text):
		return errorf(server.CodeInvalidArgument, "the source is not UTF-8 text")
	case len(text) > MaxSourceBytes:
		return errorf(server.CodeInvalidArgument, "a source may hold up to %d MB; split it", MaxSourceBytes>>20)
	case p.SourceBytes+int64(len(text)) > MaxProjectBytes:
		return errorf(server.CodeInvalidArgument, "a project may hold up to %d MB of sources", MaxProjectBytes>>20)
	}
	src := Source{ID: server.NewID("src_"), Name: name, Size: len(text)}
	if err := s.Registry.Pool().QueryRow(ctx, s.q(`INSERT INTO {{schema}}.sources (id, project_id, name, body, size_bytes) VALUES ($1,$2,$3,$4,$5) RETURNING created_at`),
		src.ID, p.ID, src.Name, text, src.Size).Scan(&src.CreatedAt); err != nil {
		return err
	}
	s.touch(ctx, p.ID)
	src.Preview = preview(text)
	return writeJSON(w, http.StatusCreated, src)
}

func (s *Studio) getSource(w http.ResponseWriter, r *http.Request, u *User) error {
	var src Source
	err := s.Registry.Pool().QueryRow(r.Context(), s.q(`SELECT s.id, s.name, s.size_bytes, s.body, s.created_at FROM {{schema}}.sources s
		JOIN {{schema}}.projects p ON p.id = s.project_id WHERE s.id = $1 AND p.id = $2 AND p.user_id = $3`),
		r.PathValue("sid"), r.PathValue("id"), u.ID).Scan(&src.ID, &src.Name, &src.Size, &src.Text, &src.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return errNotFound
	}
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, src)
}

func (s *Studio) deleteSource(w http.ResponseWriter, r *http.Request, u *User) error {
	tag, err := s.Registry.Pool().Exec(r.Context(), s.q(`DELETE FROM {{schema}}.sources s USING {{schema}}.projects p
		WHERE p.id = s.project_id AND s.id = $1 AND p.id = $2 AND p.user_id = $3`), r.PathValue("sid"), r.PathValue("id"), u.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errNotFound
	}
	s.touch(r.Context(), r.PathValue("id"))
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// preview is the first 280 characters of text, as the source listing has.
func preview(text string) string {
	if r := []rune(text); len(r) > 280 {
		return string(r[:280])
	}
	return text
}

func (s *Studio) touch(ctx context.Context, projectID string) {
	s.Registry.Pool().Exec(ctx, s.q(`UPDATE {{schema}}.projects SET updated_at = now() WHERE id = $1`), projectID)
}
