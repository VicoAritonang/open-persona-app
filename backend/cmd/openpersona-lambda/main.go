// Command openpersona-lambda runs the hosted OpenPersona API on AWS Lambda.
//
// One function does two jobs:
//
//   - HTTP: a Lambda Function URL (or API Gateway HTTP API) request runs
//     through the same handler as `openpersona-cloud serve`: knowledge,
//     chat, async jobs, pack downloads, MCP, and the API's RPCs over the
//     Connect protocol (unary only: a Function URL is HTTP/1.1 and
//     buffered, so native gRPC and streaming go to the EC2 tier).
//   - Worker: POST /v1/personas/{id}/jobs stores the job in Neon and invokes
//     this same function asynchronously with {"openpersona_job": "job_..."};
//     that invocation runs the answer and writes the result back. Clients
//     poll GET /v1/jobs/{id}. Studio trainings run the same way, with
//     {"openpersona_training": "trn_..."}.
//   - Studio: the web app's API under /studio/v1/ (package studio).
//
// Packs are pulled from the registry into /tmp on first use and stay there
// while the execution environment is warm. Streaming answers are served by
// the EC2 deployment (openpersona-cloud serve); see deploy/aws.
//
// Build (arm64, provided.al2023):
//
//	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o bootstrap ./cmd/openpersona-lambda
//
// Environment: NEON_DB_URL (or OPENPERSONA_REGISTRY_URL), OPENAI_API_KEY,
// OPENROUTER_API_KEY, OPENPERSONA_CHAT_MODEL, optional OPENPERSONA_API_KEY
// (an operator key next to the customer keys in the database),
// OPENPERSONA_WORKER_FUNCTION (default: this function), and
// OPENPERSONA_JOB_TIMEOUT (default 10m; keep it under the function timeout).
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-lambda-go/events"
	"github.com/aws/aws-lambda-go/lambda"

	"go.vicoworks.com/open-persona/llm"
	"go.vicoworks.com/open-persona/persona"
	"go.vicoworks.com/open-persona/server"
	"go.vicoworks.com/open-persona/server/rpc"

	"github.com/VicoAritonang/open-persona-app/backend/internal/health"
	"github.com/VicoAritonang/open-persona-app/backend/internal/worker"
	"github.com/VicoAritonang/open-persona-app/backend/registry"
	"github.com/VicoAritonang/open-persona-app/backend/studio"
)

var version = "dev"

type app struct {
	srv     *server.Server
	studio  *studio.Studio
	rec     *registry.Recorder
	handler func(context.Context, events.LambdaFunctionURLRequest) (events.LambdaFunctionURLResponse, error)
}

func main() {
	log.SetFlags(0)
	ctx := context.Background()
	a, err := newApp(ctx)
	if err != nil {
		log.Fatalf("init: %v", err)
	}
	lambda.Start(a.handle)
}

func newApp(ctx context.Context) (*app, error) {
	llm.LoadDotEnv()
	// One environment serves one request at a time; 4 connections cover a
	// request's parallel queries.
	reg, err := registry.Open(ctx, registry.URLFromEnv(), registry.Options{Schema: os.Getenv("OPENPERSONA_REGISTRY_SCHEMA"), MaxConns: int32(envInt("OPENPERSONA_DB_MAX_CONNS", 4))})
	if err != nil {
		return nil, err
	}
	// Usage events and key last-used times are written in one batch at the
	// end of each invocation (handle), not one by one inside the request.
	rec := reg.NewRecorder(registry.RecorderOptions{})
	keys := reg.KeyCache(rec, 30*time.Second)
	jobTimeout := 10 * time.Minute
	if v := os.Getenv("OPENPERSONA_JOB_TIMEOUT"); v != "" {
		if jobTimeout, err = time.ParseDuration(v); err != nil {
			return nil, fmt.Errorf("OPENPERSONA_JOB_TIMEOUT: %w", err)
		}
	}
	cat := &registry.Catalog{Registry: reg, Dir: filepath.Join(os.TempDir(), "openpersona-packs"), Configure: configure}
	srv := &server.Server{
		Catalog:    cat,
		Auth:       keys,
		Jobs:       reg,
		Usage:      rec,
		JobTimeout: jobTimeout,
		Version:    version,
	}
	for _, o := range strings.Split(os.Getenv("OPENPERSONA_CORS_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			srv.AllowOrigins = append(srv.AllowOrigins, o)
		}
	}
	if key := os.Getenv("OPENPERSONA_API_KEY"); key != "" {
		srv.Auth = server.AnyOf{server.StaticKey(key), keys}
	}
	if spec := os.Getenv("OPENPERSONA_CHAT_MODEL"); spec != "off" {
		if model, err := llm.FromEnv("OPENPERSONA_CHAT_MODEL", llm.DefaultChatModel); err == nil {
			srv.ChatModel = model
		} else {
			log.Printf("note: %v; chat is disabled", err)
		}
	}
	st := &studio.Studio{Registry: reg, ChatModel: srv.ChatModel, Dir: filepath.Join(os.TempDir(), "openpersona-studio")}
	st.FromEnv()
	st.OnKeyRevoked = keys.Forget
	fn := os.Getenv("OPENPERSONA_WORKER_FUNCTION")
	if fn != "" && !worker.ValidName(fn) {
		log.Printf("warning: OPENPERSONA_WORKER_FUNCTION=%q is not a function name or ARN (a Function URL is not); using this function", fn)
		fn = ""
	}
	if fn == "" {
		fn = os.Getenv("AWS_LAMBDA_FUNCTION_NAME")
	}
	if fn != "" { // on Lambda: jobs and trainings run in an async invocation, not a goroutine that would freeze
		w, err := worker.Lambda(ctx, fn)
		if err != nil {
			return nil, err
		}
		srv.Dispatch, st.Dispatch = w.Job, w.Training
	}
	rpc.Mount(srv, rpc.Options{})
	srv.Mount["/studio/"] = st.Handler()
	srv.Mount["GET /health"] = healthChecker("lambda", reg, cat, srv, st)
	h := srv.Handler()
	// OPENPERSONA_PREFETCH ("all" or "id,id"): open hot personas during init,
	// in parallel, so their first request does not pay for the download.
	if ids, ok := prefetchList(os.Getenv("OPENPERSONA_PREFETCH")); ok {
		pctx, cancel := context.WithTimeout(ctx, 8*time.Second) // init is free up to 10 s
		if err := cat.Prefetch(pctx, ids, 4); err != nil {
			log.Printf("prefetch: %v", err)
		}
		cancel()
	}
	return &app{srv: srv, studio: st, rec: rec, handler: func(ctx context.Context, ev events.LambdaFunctionURLRequest) (events.LambdaFunctionURLResponse, error) {
		return serveURL(ctx, h, ev)
	}}, nil
}

// handle routes an invocation: a worker event or an HTTP request. Before
// it returns, the batched usage and key writes go out: after the response
// the environment may freeze, and a frozen goroutine writes nothing.
func (a *app) handle(ctx context.Context, raw json.RawMessage) (out any, err error) {
	defer func() {
		fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if ferr := a.rec.Flush(fctx); ferr != nil {
			log.Printf("usage flush: %v", ferr)
		}
	}()
	return a.route(ctx, raw)
}

func (a *app) route(ctx context.Context, raw json.RawMessage) (any, error) {
	var job worker.Event
	if json.Unmarshal(raw, &job) == nil && (job.Job != "" || job.Training != "") {
		// An error makes Lambda retry the event; RunJob and RunTraining only
		// fail when they could not record the outcome, which is worth a retry.
		if job.Training != "" {
			return nil, a.studio.RunTraining(ctx, job.Training)
		}
		return nil, a.srv.RunJob(ctx, job.Job)
	}
	var ev events.LambdaFunctionURLRequest
	if err := json.Unmarshal(raw, &ev); err != nil || ev.RequestContext.HTTP.Method == "" {
		return nil, errors.New("openpersona-lambda: unrecognised event (want a Function URL request or a job)")
	}
	return a.handler(ctx, ev)
}

// healthChecker serves GET /health (no API key): this tier's version,
// uptime, models and whether Neon answers.
func healthChecker(tier string, reg *registry.Registry, cat *registry.Catalog, srv *server.Server, st *studio.Studio) *health.Checker {
	h := health.New(tier, version, reg.Ping)
	h.OpenPacks = cat.OpenPacks
	chat := ""
	if srv.ChatModel != nil {
		chat = os.Getenv("OPENPERSONA_CHAT_MODEL")
		if chat == "" {
			chat = llm.DefaultChatModel
		}
	}
	extract := st.ExtractModel
	if extract == "" {
		extract = llm.DefaultExtractModel
	}
	h.Models = map[string]string{"chat": chat, "embed": st.EmbedModel, "extract": extract}
	return h
}

// prefetchList parses OPENPERSONA_PREFETCH: "all" (every published
// persona, as nil) or a comma-separated list of ids.
func prefetchList(v string) ([]string, bool) {
	v = strings.TrimSpace(v)
	switch v {
	case "", "off", "none":
		return nil, false
	case "all", "*":
		return nil, true
	}
	var ids []string
	for _, id := range strings.Split(v, ",") {
		if id = strings.TrimSpace(id); id != "" {
			ids = append(ids, id)
		}
	}
	return ids, len(ids) > 0
}

func envInt(name string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(name)); err == nil && v > 0 {
		return v
	}
	return def
}

func configure(p *persona.Persona) error {
	if p.EmbedModel != "" && os.Getenv("OPENPERSONA_EMBED_MODEL") != "off" {
		model, err := llm.New(p.EmbedModel)
		if err != nil {
			log.Printf("note: %v; %s runs without semantic retrieval", err, p.Spec.ID)
			return nil
		}
		p.Embedder = model
	}
	return nil
}
