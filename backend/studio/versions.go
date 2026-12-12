package studio

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"go.vicoworks.com/open-persona/llm"
	"go.vicoworks.com/open-persona/persona"
	"go.vicoworks.com/open-persona/recall"
	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

func (s *Studio) listVersions(w http.ResponseWriter, r *http.Request, u *User) error {
	p, err := s.project(r.Context(), u, r.PathValue("id"))
	if err != nil {
		return err
	}
	vs, err := s.Registry.Versions(r.Context(), p.ID)
	if err != nil && !errors.Is(err, registry.ErrNotFound) {
		return err
	}
	if vs == nil {
		vs = []*registry.Version{}
	}
	return writeJSON(w, http.StatusOK, map[string]any{"versions": vs, "latest": p.LatestVersion})
}

// version returns id@ver of a project of u, any status. The ownership
// check and the registry read run together; the versions are used only
// when the project is u's.
func (s *Studio) version(ctx context.Context, u *User, id, ver string) (*registry.Version, error) {
	var vs []*registry.Version
	err := parallel(ctx, func(ctx context.Context) error {
		_, err := s.project(ctx, u, id)
		return err
	}, func(ctx context.Context) (err error) {
		vs, err = s.Registry.Versions(ctx, id)
		if errors.Is(err, registry.ErrNotFound) {
			err = nil
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	for _, v := range vs {
		if v.Version == ver {
			return v, nil
		}
	}
	return nil, errNotFound
}

func (s *Studio) getVersion(w http.ResponseWriter, r *http.Request, u *User) error {
	var v *registry.Version
	var core string
	var report, eval []byte
	err := parallel(r.Context(), func(ctx context.Context) (err error) {
		v, err = s.version(ctx, u, r.PathValue("id"), r.PathValue("ver"))
		return err
	}, func(ctx context.Context) error {
		err := s.Registry.Pool().QueryRow(ctx, s.q(`SELECT core, report, eval FROM {{schema}}.persona_versions WHERE persona_id = $1 AND version = $2`),
			r.PathValue("id"), r.PathValue("ver")).Scan(&core, &report, &eval)
		if errors.Is(err, pgx.ErrNoRows) {
			return errNotFound
		}
		return err
	})
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]any{"version": v, "core": core, "report": json.RawMessage(orNull(report)), "eval": json.RawMessage(orNull(eval))})
}

func orNull(b []byte) []byte {
	if len(b) == 0 {
		return []byte("null")
	}
	return b
}

func (s *Studio) setVersionStatus(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Status string `json:"status"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	ctx := r.Context()
	v, err := s.version(ctx, u, r.PathValue("id"), r.PathValue("ver"))
	if err != nil {
		return err
	}
	switch req.Status {
	case registry.StatusDraft, registry.StatusPublished, registry.StatusDeprecated, registry.StatusYanked:
	default:
		return errorf(server.CodeInvalidArgument, "status is draft, published, deprecated or yanked")
	}
	if err := s.Registry.SetStatus(ctx, v.PersonaID, v.Version, req.Status); err != nil {
		return err
	}
	if v, err = s.version(ctx, u, v.PersonaID, v.Version); err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, v)
}

// Unit is a knowledge unit of a version, from the registry's copy.
type Unit struct {
	ID    int64    `json:"id"`
	Kind  string   `json:"kind"`
	Title string   `json:"title"`
	Body  string   `json:"body"`
	Tags  []string `json:"tags"`
}

// listUnits lists the units of a version: ?q= searches title and body,
// ?kind= filters, ?limit= caps (default 2000).
func (s *Studio) listUnits(w http.ResponseWriter, r *http.Request, u *User) error {
	ctx := r.Context()
	v, err := s.version(ctx, u, r.PathValue("id"), r.PathValue("ver"))
	if err != nil {
		return err
	}
	limit := 2000
	if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 && l < 10000 {
		limit = l
	}
	q, kind := trimmed(r.URL.Query().Get("q")), trimmed(r.URL.Query().Get("kind"))
	rows, err := s.Registry.Pool().Query(ctx, s.q(`SELECT unit_id, kind, title, body, tags FROM {{schema}}.persona_units
		WHERE persona_id = $1 AND version = $2 AND ($3 = '' OR kind = $3)
		AND ($4 = '' OR to_tsvector('simple', title || ' ' || body) @@ plainto_tsquery('simple', $4) OR title ILIKE '%' || $4 || '%')
		ORDER BY kind, title LIMIT $5`), v.PersonaID, v.Version, kind, q, limit)
	if err != nil {
		return err
	}
	units, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Unit, error) {
		var x Unit
		err := row.Scan(&x.ID, &x.Kind, &x.Title, &x.Body, &x.Tags)
		return x, err
	})
	if err != nil {
		return err
	}
	if units == nil {
		units = []Unit{}
	}
	var total int
	s.Registry.Pool().QueryRow(ctx, s.q(`SELECT count(*) FROM {{schema}}.persona_units WHERE persona_id = $1 AND version = $2`), v.PersonaID, v.Version).Scan(&total)
	return writeJSON(w, http.StatusOK, map[string]any{"units": units, "total": total})
}

// item is a retrieved unit or source excerpt.
type item struct {
	Kind     string   `json:"kind"`
	Title    string   `json:"title"`
	Body     string   `json:"body"`
	Score    float64  `json:"score"`
	Channels []string `json:"channels,omitempty"`
}

func items(list []recall.Item) []item {
	out := make([]item, 0, len(list))
	for _, it := range list {
		out = append(out, item{Kind: string(it.Node.Kind), Title: it.Node.Title, Body: it.Node.Body, Score: it.Score, Channels: it.Channels})
	}
	return out
}

type knowledgeReply struct {
	Units   []item `json:"units"`
	Sources []item `json:"sources"`
	Text    string `json:"text"`
}

func knowledgeOf(k *persona.Knowledge) *knowledgeReply {
	if k == nil {
		return &knowledgeReply{Units: []item{}, Sources: []item{}}
	}
	return &knowledgeReply{Units: items(k.Units), Sources: items(k.Sources), Text: k.Text()}
}

func (s *Studio) knowledge(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Query   string `json:"query"`
		Units   int    `json:"units,omitempty"`
		Sources int    `json:"sources,omitempty"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	if trimmed(req.Query) == "" {
		return errorf(server.CodeInvalidArgument, "query is empty")
	}
	p, release, err := s.open(r.Context(), u, r.PathValue("id"), r.PathValue("ver"))
	if err != nil {
		return err
	}
	defer release()
	k, err := p.Retrieve(r.Context(), req.Query, persona.RetrieveOptions{Units: req.Units, Sources: req.Sources})
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, knowledgeOf(k))
}

// chat answers as the version, for the playground. With "stream": true on a
// host that can flush (EC2), it sends the serving API's events: delta,
// then done (or error).
func (s *Studio) chat(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Messages []llm.Message `json:"messages"`
		Stream   bool          `json:"stream,omitempty"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	if len(req.Messages) == 0 || req.Messages[len(req.Messages)-1].Role != "user" {
		return errorf(server.CodeInvalidArgument, "messages must end with a user message")
	}
	for _, m := range req.Messages {
		if m.Role != "user" && m.Role != "assistant" {
			return errorf(server.CodeInvalidArgument, "message roles are user and assistant; the persona supplies the system prompt")
		}
	}
	if s.ChatModel == nil {
		return errorf(server.CodeUnavailable, "no chat model is configured")
	}
	ctx := r.Context()
	p, release, err := s.open(ctx, u, r.PathValue("id"), r.PathValue("ver"))
	if err != nil {
		return err
	}
	defer release()
	type done struct {
		Content   string          `json:"content"`
		System    string          `json:"system"`
		Knowledge *knowledgeReply `json:"knowledge"`
		Usage     llm.Usage       `json:"usage"`
	}
	flusher, canStream := w.(http.Flusher)
	if !req.Stream || !canStream {
		reply, err := p.Chat(ctx, s.ChatModel, req.Messages, persona.ChatOptions{})
		if err != nil {
			return &server.Error{Code: server.CodeUpstream, Message: "the chat model failed: " + err.Error(), Err: err}
		}
		return writeJSON(w, http.StatusOK, done{reply.Content, reply.System, knowledgeOf(reply.Knowledge), reply.Usage})
	}
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	send := func(event string, v any) error {
		data, _ := json.Marshal(v)
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data); err != nil {
			return err
		}
		flusher.Flush()
		return nil
	}
	reply, err := p.ChatStream(ctx, s.ChatModel, req.Messages, persona.ChatOptions{}, func(delta string) error {
		return send("delta", map[string]string{"text": delta})
	})
	if err != nil {
		send("error", server.ErrorBody{Error: "the chat model failed: " + err.Error(), Code: server.CodeUpstream})
		return nil
	}
	send("done", done{reply.Content, reply.System, knowledgeOf(reply.Knowledge), reply.Usage})
	return nil
}

// evaluate scores the version against the project's questions (or the
// ones in the request). With "answers": true each question is also
// answered by the chat model, one call per question.
func (s *Studio) evaluate(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Cases   []persona.EvalCase `json:"cases,omitempty"`
		Answers bool               `json:"answers,omitempty"`
	}
	if r.ContentLength != 0 {
		if err := decode(r, &req); err != nil {
			return err
		}
	}
	ctx := r.Context()
	proj, err := s.project(ctx, u, r.PathValue("id"))
	if err != nil {
		return err
	}
	cases := proj.Eval
	if len(req.Cases) > 0 {
		if cases, err = cleanEval(req.Cases); err != nil {
			return err
		}
	}
	if len(cases) == 0 {
		return errorf(server.CodeInvalidArgument, "write some evaluation questions first")
	}
	p, release, err := s.open(ctx, u, proj.ID, r.PathValue("ver"))
	if err != nil {
		return err
	}
	defer release()
	// Questions are scored in parallel; with answers each is a model call.
	opt := persona.EvalOptions{Concurrency: 8}
	if req.Answers {
		if s.ChatModel == nil {
			return errorf(server.CodeUnavailable, "no chat model is configured")
		}
		opt.Chat = s.ChatModel
	}
	res, err := p.Evaluate(ctx, cases, opt)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, res)
}

// open returns the pack of a project version for the playground, pulled
// from the registry into Dir on first use. Call release when done.
func (s *Studio) open(ctx context.Context, u *User, id, ver string) (*persona.Persona, func(), error) {
	v, err := s.version(ctx, u, id, ver)
	if err != nil {
		return nil, nil, err
	}
	if v.Status == registry.StatusYanked {
		return nil, nil, errorf(server.CodeInvalidArgument, "%s@%s was yanked", id, ver)
	}
	return s.packs.acquire(v.PersonaID+"@"+v.Version, v.SHA256, func() (*persona.Persona, error) {
		if err := os.MkdirAll(s.Dir, 0o755); err != nil {
			return nil, err
		}
		path := filepath.Join(s.Dir, v.PersonaID+"@"+v.Version+persona.PackExt)
		if _, _, err := s.Registry.Pull(ctx, v.PersonaID, v.Version, path); err != nil {
			return nil, err
		}
		p, err := persona.Open(path)
		if err != nil {
			return nil, err
		}
		if p.EmbedModel != "" && p.EmbedModel == s.EmbedModel {
			if emb := s.embedder(); emb != nil {
				p.Embedder = emb
			}
		} else if p.EmbedModel != "" && s.EmbedModel != "off" {
			if m, err := llm.New(p.EmbedModel); err == nil {
				p.Embedder = m
			}
		}
		return p, nil
	})
}

// packCache keeps the most recently used playground packs open, closing the
// least recently used one that no request holds when it is full.
type packCache struct {
	mu      sync.Mutex
	entries map[string]*packEntry
}

type packEntry struct {
	once sync.Once
	p    *persona.Persona
	err  error
	sha  string
	refs int
	used time.Time
}

const maxOpenPacks = 8

func (c *packCache) acquire(key, sha string, load func() (*persona.Persona, error)) (*persona.Persona, func(), error) {
	c.mu.Lock()
	if c.entries == nil {
		c.entries = make(map[string]*packEntry)
	}
	e := c.entries[key]
	if e == nil || e.sha != sha {
		e = &packEntry{sha: sha}
		c.entries[key] = e
		c.evict()
	}
	e.refs++
	e.used = time.Now()
	c.mu.Unlock()

	e.once.Do(func() { e.p, e.err = load() })
	release := func() {
		c.mu.Lock()
		e.refs--
		c.mu.Unlock()
	}
	if e.err != nil {
		release()
		c.mu.Lock()
		if c.entries[key] == e {
			delete(c.entries, key) // let the next request try again
		}
		c.mu.Unlock()
		return nil, nil, e.err
	}
	return e.p, release, nil
}

// evict closes idle packs beyond the limit. Called with mu held.
func (c *packCache) evict() {
	for len(c.entries) > maxOpenPacks {
		var oldKey string
		var old *packEntry
		for k, e := range c.entries {
			if e.refs == 0 && e.p != nil && (old == nil || e.used.Before(old.used)) {
				oldKey, old = k, e
			}
		}
		if old == nil {
			return
		}
		old.p.Close()
		os.Remove(old.p.Path())
		delete(c.entries, oldKey)
	}
}

func (c *packCache) close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	var errs []error
	for k, e := range c.entries {
		if e.p != nil {
			errs = append(errs, e.p.Close())
		}
		delete(c.entries, k)
	}
	return errors.Join(errs...)
}
