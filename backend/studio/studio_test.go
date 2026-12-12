package studio

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"go.vicoworks.com/open-persona/llm"
	"go.vicoworks.com/open-persona/persona"
	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

func TestNextVersion(t *testing.T) {
	for _, c := range []struct {
		taken []string
		want  string
	}{
		{nil, "0.1.0"},
		{[]string{"0.1.0"}, "0.1.1"},
		{[]string{"0.1.9", "0.1.10", "0.1.2"}, "0.1.11"},
		{[]string{"1.0.0-rc.1"}, "1.0.0"},
		{[]string{"junk", "2.3.4"}, "2.3.5"},
	} {
		if got := nextVersion(c.taken); got != c.want {
			t.Errorf("nextVersion(%v) = %s, want %s", c.taken, got, c.want)
		}
	}
}

func TestCleanEval(t *testing.T) {
	got, err := cleanEval([]persona.EvalCase{{Q: " How much? ", Expect: []string{" Rp 5.000 ", ""}}, {}})
	if err != nil || len(got) != 1 || got[0].Q != "How much?" || len(got[0].Expect) != 1 || got[0].Expect[0] != "Rp 5.000" {
		t.Fatalf("cleanEval = %+v, %v", got, err)
	}
	if _, err := cleanEval([]persona.EvalCase{{Q: "no facts"}}); err == nil {
		t.Fatal("a question without expected facts was accepted")
	}
}

func TestProgressFromTrainerLog(t *testing.T) {
	var mu sync.Mutex
	var last [3]any
	p := newProgress(0, func(stage string, total, done int) {
		mu.Lock()
		last = [3]any{stage, total, done}
		mu.Unlock()
	})
	// The library's Trainer log lines, as Train writes them.
	p.logf("training %s@%s: %d sources, %d chunks, %d workers", "fina", "0.1.0", 1, 2, 8)
	if stage, total, _ := p.snapshot(); stage != StageExtracting || total != 2 {
		t.Fatalf("after start: %s, %d chunks", stage, total)
	}
	p.logf("  chunk %d/%d %q: %d units", 1, 2, "a", 3)
	p.logf("  chunk %d/%d %q: %d units", 2, 2, "b", 1)
	if stage, _, done := p.snapshot(); stage != StageAssembling || done != 2 {
		t.Fatalf("after the last chunk: %s, %d done", stage, done)
	}
	p.logf("embedding %d nodes", 9)
	if stage, _, _ := p.snapshot(); stage != StageEmbedding {
		t.Fatalf("stage %s, want embedding", stage)
	}
	p.logf("eval: %d/%d questions fully covered, %.0f%% of expected facts in context", 1, 1, 100.0)
	p.set(StagePublishing)
	p.close()
	mu.Lock()
	defer mu.Unlock()
	if last != [3]any{StagePublishing, 2, 2} {
		t.Fatalf("last write %v, want publishing 2/2", last)
	}
}

// The trainer's extraction goroutines call logf; a slow database must not
// slow them down.
func TestProgressNeverBlocksTheTrainer(t *testing.T) {
	var writes atomic.Int32
	p := newProgress(10*time.Millisecond, func(string, int, int) {
		writes.Add(1)
		time.Sleep(200 * time.Millisecond) // a slow UPDATE
	})
	p.logf("training %s@%s: %d sources, %d chunks, %d workers", "x", "0.1.0", 1, 4000, 8)
	start := time.Now()
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 500; i++ {
				p.logf("  chunk %d/%d %q: %d units", i, 4000, "c", 1)
			}
		}()
	}
	wg.Wait()
	if d := time.Since(start); d > 150*time.Millisecond {
		t.Fatalf("4000 progress lines took %s: logf waited for the database", d)
	}
	p.close()
	if _, _, done := p.snapshot(); done != 4000 {
		t.Fatalf("counted %d chunks, want 4000", done)
	}
	if n := writes.Load(); n > 4 {
		t.Fatalf("%d writes for one burst, want a handful", n)
	}
}

type fakeLLM func(req llm.Request) string

func (f fakeLLM) Complete(_ context.Context, req llm.Request) (llm.Response, error) {
	return llm.Response{Content: f(req), Usage: llm.Usage{PromptTokens: 10, CompletionTokens: 5, Calls: 1}}, nil
}

var fakeModel = fakeLLM(func(req llm.Request) string {
	if strings.HasPrefix(req.Messages[0].Content, "You are writing the core identity") {
		return `{"identity":"You are Fina.","principles":["Follow policy."],"style":"Precise."}`
	}
	if strings.HasPrefix(req.Messages[0].Content, "You are compiling") {
		return `{"units":[{"kind":"rule","title":"Approval threshold","body":"WHEN a payment exceeds Rp 25.000.000 THEN the CFO approves it.","tags":["approval","payments"]}]}`
	}
	return "The CFO approves payments above Rp 25.000.000."
})

// The end-to-end test needs Postgres, like the registry's: it runs only when
// OPENPERSONA_TEST_REGISTRY_URL is set, in a throwaway schema.
func TestStudioEndToEnd(t *testing.T) {
	url := os.Getenv("OPENPERSONA_TEST_REGISTRY_URL")
	if url == "" {
		t.Skip("OPENPERSONA_TEST_REGISTRY_URL is not set")
	}
	ctx := context.Background()
	suffix := make([]byte, 4)
	rand.Read(suffix)
	reg, err := registry.Open(ctx, url, registry.Options{Schema: "openpersona_test_" + hex.EncodeToString(suffix)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { reg.DropSchema(context.Background()); reg.Close() })
	if _, err := reg.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	st := &Studio{Registry: reg, Extractor: fakeModel, ChatModel: fakeModel, EmbedModel: "off", Dir: t.TempDir(), InviteCode: "lab"}
	defer st.Close()
	ts := httptest.NewServer(st.Handler())
	defer ts.Close()

	call := func(token, method, path string, body any, want int, out any) {
		t.Helper()
		var rd *bytes.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			rd = bytes.NewReader(b)
		} else {
			rd = bytes.NewReader(nil)
		}
		req, _ := http.NewRequest(method, ts.URL+"/studio/v1/"+path, rd)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var raw json.RawMessage
		json.NewDecoder(resp.Body).Decode(&raw)
		if resp.StatusCode != want {
			t.Fatalf("%s %s: status %d, want %d: %s", method, path, resp.StatusCode, want, raw)
		}
		if out != nil {
			if err := json.Unmarshal(raw, out); err != nil {
				t.Fatalf("%s %s: %v: %s", method, path, err, raw)
			}
		}
	}

	// Accounts.
	call("", "POST", "auth/signup", map[string]string{"email": "a@example.com", "password": "correct horse"}, 403, nil)
	var sess Session
	call("", "POST", "auth/signup", map[string]string{"email": "A@example.com", "password": "correct horse", "invite": "lab"}, 201, &sess)
	call("", "POST", "auth/signup", map[string]string{"email": "a@example.com", "password": "another one", "invite": "lab"}, 409, nil)
	call("", "POST", "auth/login", map[string]string{"email": "a@example.com", "password": "wrong password"}, 401, nil)
	call("", "POST", "auth/login", map[string]string{"email": "a@example.com", "password": "correct horse"}, 200, &sess)
	tok := sess.Token
	var me User
	call(tok, "GET", "me", nil, 200, &me)
	if me.Email != "a@example.com" || me.Name != "a" {
		t.Fatalf("me = %+v", me)
	}
	call("", "GET", "projects", nil, 401, nil)

	// A project with a source and a question.
	var p Project
	call(tok, "POST", "projects", map[string]any{"spec": persona.Spec{Name: "Fina", Role: "Finance controller"}}, 201, &p)
	if p.ID != "fina" {
		t.Fatalf("project id %q", p.ID)
	}
	call(tok, "POST", "projects", map[string]any{"spec": persona.Spec{Name: "Fina", Role: "Again"}}, 409, nil)
	call(tok, "POST", "projects/fina/sources", map[string]string{"name": "policy.md", "text": "# Payments\n\nThe CFO approves every payment above Rp 25.000.000."}, 201, nil)
	call(tok, "PUT", "projects/fina", map[string]any{"eval": []persona.EvalCase{{Q: "Who approves large payments?", Expect: []string{"CFO"}}}}, 200, &p)
	if p.Sources != 1 || len(p.Eval) != 1 {
		t.Fatalf("project = %+v", p)
	}

	// Another user sees none of it.
	var other Session
	call("", "POST", "auth/signup", map[string]string{"email": "b@example.com", "password": "correct horse", "invite": "lab"}, 201, &other)
	call(other.Token, "GET", "projects/fina", nil, 404, nil)
	call(other.Token, "POST", "projects", map[string]any{"id": "fina", "spec": persona.Spec{Name: "Fina", Role: "Copy"}}, 409, nil)

	// Train: the run happens in a goroutine; poll it.
	var tr Training
	call(tok, "POST", "projects/fina/trainings", nil, 202, &tr)
	if tr.Version != "0.1.0" || tr.Status != server.JobQueued {
		t.Fatalf("training = %+v", tr)
	}
	deadline := time.Now().Add(30 * time.Second)
	for tr.Status != server.JobSucceeded {
		if tr.Status == server.JobFailed || time.Now().After(deadline) {
			t.Fatalf("training = %+v", tr)
		}
		time.Sleep(200 * time.Millisecond)
		call(tok, "GET", "projects/fina/trainings/"+tr.ID, nil, 200, &tr)
	}
	if tr.ChunksTotal != 1 || tr.ChunksDone != 1 || tr.Stage != StageDone || tr.PromptTokens == 0 {
		t.Fatalf("finished training = %+v", tr)
	}

	// The version is a draft in the registry, owned by the user.
	var vs struct {
		Versions []*registry.Version `json:"versions"`
	}
	call(tok, "GET", "projects/fina/versions", nil, 200, &vs)
	if len(vs.Versions) != 1 || vs.Versions[0].Status != registry.StatusDraft || vs.Versions[0].Eval == nil || vs.Versions[0].Eval.Passed != 1 {
		t.Fatalf("versions = %+v", vs.Versions)
	}
	var units struct {
		Units []Unit `json:"units"`
		Total int    `json:"total"`
	}
	call(tok, "GET", "projects/fina/versions/0.1.0/units?q=CFO", nil, 200, &units)
	if units.Total != 1 || len(units.Units) != 1 || len(units.Units[0].Tags) != 2 {
		t.Fatalf("units = %+v", units)
	}
	var k knowledgeReply
	call(tok, "POST", "projects/fina/versions/0.1.0/knowledge", map[string]string{"query": "payment approval"}, 200, &k)
	if len(k.Units) == 0 || k.Units[0].Title != "Approval threshold" {
		t.Fatalf("knowledge = %+v", k)
	}
	var reply struct {
		Content string `json:"content"`
	}
	call(tok, "POST", "projects/fina/versions/0.1.0/chat", map[string]any{"messages": []llm.Message{{Role: "user", Content: "Who approves?"}}}, 200, &reply)
	if !strings.Contains(reply.Content, "CFO") {
		t.Fatalf("chat = %+v", reply)
	}
	var ev persona.EvalResult
	call(tok, "POST", "projects/fina/versions/0.1.0/evaluate", nil, 200, &ev)
	if ev.Cases != 1 || ev.Passed != 1 {
		t.Fatalf("evaluate = %+v", ev)
	}

	// Publish, then a key for it.
	call(tok, "POST", "projects/fina/versions/0.1.0/status", map[string]string{"status": "published"}, 200, nil)
	call(tok, "GET", "projects/fina", nil, 200, &p)
	if p.LatestVersion != "0.1.0" || p.LastTraining == nil || p.LastTraining.ID != tr.ID {
		t.Fatalf("published project = %+v", p)
	}
	call(tok, "POST", "projects/fina/trainings", map[string]string{"version": "0.1.0"}, 409, nil)
	call(tok, "POST", "keys", map[string]any{"name": "prod", "personas": []string{"kora"}, "scopes": []string{"knowledge"}}, 400, nil)
	var created struct {
		Key    string       `json:"key"`
		Record registry.Key `json:"record"`
	}
	call(tok, "POST", "keys", map[string]any{"name": "prod", "personas": []string{"fina"}, "scopes": []string{"knowledge", "chat"}}, 201, &created)
	if pr, err := reg.Authenticate(ctx, created.Key); err != nil || !pr.Can(server.ScopeChat, "fina") || pr.Can(server.ScopeChat, "kora") {
		t.Fatalf("key principal = %+v, %v", pr, err)
	}
	call(other.Token, "DELETE", "keys/"+created.Record.ID, nil, 404, nil)
	call(tok, "DELETE", "keys/"+created.Record.ID, nil, 204, nil)
	if _, err := reg.Authenticate(ctx, created.Key); err == nil {
		t.Fatal("a revoked key still authenticates")
	}

	call(tok, "POST", "auth/logout", nil, 204, nil)
	call(tok, "GET", "me", nil, 401, nil)
}

// blockingLLM waits until its context ends, like a model call cut off by a restart.
type blockingLLM struct{ started chan struct{} }

func (b blockingLLM) Complete(ctx context.Context, req llm.Request) (llm.Response, error) {
	select {
	case b.started <- struct{}{}:
	default:
	}
	<-ctx.Done()
	return llm.Response{}, ctx.Err()
}

// Shutdown ends the trainings running in this process and records why, so
// none stays "running" until it is declared stale.
func TestStudioShutdownRecordsRunningTrainings(t *testing.T) {
	url := os.Getenv("OPENPERSONA_TEST_REGISTRY_URL")
	if url == "" {
		t.Skip("OPENPERSONA_TEST_REGISTRY_URL is not set")
	}
	ctx := context.Background()
	suffix := make([]byte, 4)
	rand.Read(suffix)
	reg, err := registry.Open(ctx, url, registry.Options{Schema: "openpersona_test_" + hex.EncodeToString(suffix)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { reg.DropSchema(context.Background()); reg.Close() })
	if _, err := reg.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{}, 1)
	st := &Studio{Registry: reg, Extractor: blockingLLM{started}, EmbedModel: "off", Dir: t.TempDir()}
	ts := httptest.NewServer(st.Handler())
	defer ts.Close()
	post := func(token, path string, body any, out any) {
		t.Helper()
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest("POST", ts.URL+"/studio/v1/"+path, bytes.NewReader(b))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode >= 300 {
			t.Fatalf("POST %s: %d", path, resp.StatusCode)
		}
		if out != nil {
			json.NewDecoder(resp.Body).Decode(out)
		}
	}
	var sess Session
	post("", "auth/signup", map[string]string{"email": "c@example.com", "password": "correct horse"}, &sess)
	post(sess.Token, "projects", map[string]any{"spec": persona.Spec{Name: "Kas", Role: "Cashier"}}, nil)
	post(sess.Token, "projects/kas/sources", map[string]string{"name": "a.md", "text": "# Kas\n\nPetty cash is counted daily."}, nil)
	var tr Training
	post(sess.Token, "projects/kas/trainings", nil, &tr)
	select {
	case <-started: // the run is inside the model call
	case <-time.After(20 * time.Second):
		t.Fatal("the training never reached the model")
	}

	sctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if err := st.Shutdown(sctx); err != nil {
		t.Fatal(err)
	}
	got, err := st.scanTraining(reg.Pool().QueryRow(ctx, reg.Q(`SELECT `+trainingCols+` FROM {{schema}}.trainings WHERE id = $1`), tr.ID))
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != server.JobFailed || got.Error != msgRestarted {
		t.Fatalf("after shutdown: %s %q, want failed %q", got.Status, got.Error, msgRestarted)
	}
}
