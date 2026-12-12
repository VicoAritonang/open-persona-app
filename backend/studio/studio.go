// Package studio is the API behind the OpenPersona web app: accounts,
// persona projects and their training material, training runs, the
// versions they produce, a playground, and the API keys customers use.
//
// It lives next to the serving API (package server of the library) and is
// mounted on both tiers under /studio/v1/. Requests carry a session token
// from sign-in, not a customer API key. Training is an async job: Lambda
// runs it in an async invocation (Dispatch), the EC2 server in a goroutine.
// Every version it produces is pushed to the registry as a draft, owned by
// the user, and served by the serving API once published.
package studio

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/sync/errgroup"

	"go.vicoworks.com/open-persona/llm"
	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

// Limits on what one user may store and run.
const (
	MaxSourceBytes  = 1 << 20 // one training document
	MaxProjectBytes = 3 << 20 // all of a project's documents
	MaxEvalCases    = 200
	maxBody         = 4 << 20
)

// Studio serves the studio API. Registry is required; the rest is optional.
type Studio struct {
	Registry *registry.Registry
	// Dispatch starts a stored training outside the request, for example by
	// invoking a Lambda function asynchronously. When nil, trainings run in
	// a goroutine of this process.
	Dispatch func(ctx context.Context, trainingID string) error
	// ChatModel answers in the playground.
	ChatModel llm.Client
	// ExtractModel ("provider:model") compiles sources into knowledge units
	// (default llm.DefaultExtractModel). EmbedModel adds vectors to the
	// packs it trains and embeds playground queries; "" or "off" disables.
	ExtractModel string
	EmbedModel   string
	// Extractor, when set, is used instead of a client for ExtractModel
	// (tests use a fake).
	Extractor llm.Client
	// Dir caches packs opened in the playground and holds packs being trained.
	Dir string
	// InviteCode, when set, is required to sign up.
	InviteCode string
	// TrainingTimeout bounds one training run (default 14 minutes, under
	// Lambda's 15). TrainingsPerDay caps runs per user (default 10).
	TrainingTimeout time.Duration
	TrainingsPerDay int
	// TrainConcurrency is the number of chunks extracted in parallel in one
	// training (default 8). MaxLocalTrainings caps trainings running at once
	// in this process when there is no Dispatch (default 2); the rest wait,
	// queued.
	TrainConcurrency  int
	MaxLocalTrainings int
	// OnKeyRevoked is told about a key a user revoked, for example to drop
	// it from a registry.KeyCache at once. Optional.
	OnKeyRevoked func(keyID string)
	Logf         func(format string, args ...any)

	packs packCache
	embMu sync.Mutex
	emb   llm.Embedder

	lifeOnce sync.Once
	life     context.Context
	stopLife context.CancelFunc
	slots    chan struct{}
	runs     sync.WaitGroup
}

// FromEnv fills the optional settings from the environment:
// OPENPERSONA_EXTRACT_MODEL, OPENPERSONA_EMBED_MODEL,
// OPENPERSONA_STUDIO_INVITE, OPENPERSONA_STUDIO_TRAININGS_PER_DAY,
// OPENPERSONA_TRAIN_CONCURRENCY and OPENPERSONA_MAX_TRAININGS.
func (s *Studio) FromEnv() {
	s.ExtractModel = os.Getenv("OPENPERSONA_EXTRACT_MODEL")
	s.EmbedModel = os.Getenv("OPENPERSONA_EMBED_MODEL")
	if s.EmbedModel == "" {
		s.EmbedModel = llm.DefaultEmbedModel
	}
	s.InviteCode = os.Getenv("OPENPERSONA_STUDIO_INVITE")
	if v := os.Getenv("OPENPERSONA_STUDIO_TRAININGS_PER_DAY"); v != "" {
		fmt.Sscan(v, &s.TrainingsPerDay)
	}
	if v := os.Getenv("OPENPERSONA_TRAIN_CONCURRENCY"); v != "" {
		fmt.Sscan(v, &s.TrainConcurrency)
	}
	if v := os.Getenv("OPENPERSONA_MAX_TRAININGS"); v != "" {
		fmt.Sscan(v, &s.MaxLocalTrainings)
	}
	if s.Dir == "" {
		s.Dir = filepath.Join(os.TempDir(), "openpersona-studio")
	}
}

func (s *Studio) logf(format string, args ...any) {
	if s.Logf != nil {
		s.Logf(format, args...)
		return
	}
	log.Printf(format, args...)
}

func (s *Studio) q(sql string) string { return s.Registry.Q(sql) }

// embedder returns the embedding client, or nil when embeddings are off or
// not configured.
func (s *Studio) embedder() llm.Embedder {
	if s.EmbedModel == "" || s.EmbedModel == "off" {
		return nil
	}
	s.embMu.Lock()
	defer s.embMu.Unlock()
	if s.emb == nil {
		m, err := llm.New(s.EmbedModel)
		if err != nil {
			s.logf("studio: %v; training without embeddings", err)
			s.EmbedModel = "off"
			return nil
		}
		s.emb = m
	}
	return s.emb
}

// Handler returns the studio API. Mount it at "/studio/".
func (s *Studio) Handler() http.Handler {
	mux := http.NewServeMux()
	route := func(pattern string, h func(http.ResponseWriter, *http.Request, *User) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			r.Body = http.MaxBytesReader(w, r.Body, maxBody)
			u, err := s.authenticate(r)
			if err == nil {
				err = h(w, r, u)
			}
			if err != nil {
				fail(w, err)
			}
		})
	}
	public := func(pattern string, h func(http.ResponseWriter, *http.Request) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			r.Body = http.MaxBytesReader(w, r.Body, maxBody)
			if err := h(w, r); err != nil {
				fail(w, err)
			}
		})
	}
	const v = "/studio/v1/"
	public("POST "+v+"auth/signup", s.signup)
	public("POST "+v+"auth/login", s.login)
	public("POST "+v+"auth/logout", s.logout)
	route("GET "+v+"me", s.me)

	route("GET "+v+"projects", s.listProjects)
	route("POST "+v+"projects", s.createProject)
	route("GET "+v+"projects/{id}", s.getProject)
	route("PUT "+v+"projects/{id}", s.updateProject)
	route("DELETE "+v+"projects/{id}", s.deleteProject)

	route("GET "+v+"projects/{id}/sources", s.listSources)
	route("POST "+v+"projects/{id}/sources", s.addSource)
	route("GET "+v+"projects/{id}/sources/{sid}", s.getSource)
	route("DELETE "+v+"projects/{id}/sources/{sid}", s.deleteSource)

	route("GET "+v+"projects/{id}/trainings", s.listTrainings)
	route("POST "+v+"projects/{id}/trainings", s.startTraining)
	route("GET "+v+"projects/{id}/trainings/{tid}", s.getTraining)

	route("GET "+v+"projects/{id}/versions", s.listVersions)
	route("GET "+v+"projects/{id}/versions/{ver}", s.getVersion)
	route("POST "+v+"projects/{id}/versions/{ver}/status", s.setVersionStatus)
	route("GET "+v+"projects/{id}/versions/{ver}/units", s.listUnits)
	route("POST "+v+"projects/{id}/versions/{ver}/knowledge", s.knowledge)
	route("POST "+v+"projects/{id}/versions/{ver}/chat", s.chat)
	route("POST "+v+"projects/{id}/versions/{ver}/evaluate", s.evaluate)

	route("GET "+v+"keys", s.listKeys)
	route("POST "+v+"keys", s.createKey)
	route("DELETE "+v+"keys/{kid}", s.revokeKey)
	route("GET "+v+"usage", s.usage)
	return mux
}

// Close closes the packs the playground opened.
func (s *Studio) Close() error { return s.packs.close() }

// Errors are the serving API's: the same codes and JSON body.
func errorf(code server.Code, format string, args ...any) error {
	return &server.Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

// codeConflict is the studio's one code beyond the serving API's: the
// thing being created exists already (HTTP 409).
const codeConflict server.Code = "already_exists"

var errNotFound = errorf(server.CodeNotFound, "not found")

func status(c server.Code) int {
	if c == codeConflict {
		return http.StatusConflict
	}
	return c.HTTPStatus()
}

func fail(w http.ResponseWriter, err error) {
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		err = errorf(server.CodeInvalidArgument, "request body is larger than %d bytes", mbe.Limit)
	}
	e := server.AsError(err)
	if e.Code == server.CodeInternal {
		log.Printf("studio: %v", err)
		e = &server.Error{Code: server.CodeInternal, Message: "internal error"}
	}
	writeJSON(w, status(e.Code), server.ErrorBody{Error: e.Message, Code: e.Code})
}

func writeJSON(w http.ResponseWriter, status int, v any) error {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	return json.NewEncoder(w).Encode(v)
}

func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return err
		}
		return errorf(server.CodeInvalidArgument, "bad JSON body: %v", err)
	}
	return nil
}

// parallel runs independent queries of one request at the same time and
// returns the first error. Each gets a context cancelled when another fails.
func parallel(ctx context.Context, fns ...func(context.Context) error) error {
	g, ctx := errgroup.WithContext(ctx)
	for _, fn := range fns {
		g.Go(func() error { return fn(ctx) })
	}
	return g.Wait()
}

func isUniqueViolation(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "23505"
}

func trimmed(s string) string { return strings.TrimSpace(s) }
