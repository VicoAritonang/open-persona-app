# Changelog

All notable changes to the OpenPersona App backend. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added

- `GET /health` on both tiers, without an API key: tier, version, region, Lambda function and memory, uptime, whether this environment just started cold, open packs, configured models, and whether Neon answers (with latency). 503 when the database does not answer. The database ping is cached for 5 s and shared by concurrent requests (singleflight); the report never contains URLs, keys, persona ids or driver errors. `/healthz` stays as the bare liveness check.

- Concurrency on the request path. `registry.Recorder`: one goroutine writes usage events (COPY) and API keys' last-used times in batches, off the request path; it writes inline only when its queue is full, and keeps events while the database is down. `registry.KeyCache`: API keys are authenticated from memory for 30 s, concurrent requests with one key share a single lookup (singleflight), and a revoke in the studio drops the key at once. On EC2, `GET /v1/personas/{id}` went from 780 to 880 req/s (now CPU-bound in the library) and knowledge p95 from 2.0 s to 1.1 s at 20 concurrent requests; `GET /v1/personas` serves 3,200 req/s.
- `registry.Catalog` refreshes in the background (stale-while-revalidate): a request never waits for the registry once a persona is open, replaced versions are closed after `Retire` (20 min) instead of staying open forever, and `Prefetch` opens personas in parallel. EC2 prefetches every published persona at start (`OPENPERSONA_PREFETCH`, default `all`); Lambda during init when set.
- Studio: a request's independent queries run in parallel (errgroup); training progress goes through a writer goroutine, so extraction workers never wait on the database; `OPENPERSONA_TRAIN_CONCURRENCY` (default 8), `OPENPERSONA_MAX_TRAININGS` (local runs at once, default 2); evaluation scores 8 questions at a time.
- EC2 shuts down gracefully: open streams get 30 s, running trainings are recorded as failed ("the server restarted") instead of staying "running", and queued usage is written before the pool closes.
- `registry.Options.MaxConns` (`OPENPERSONA_DB_MAX_CONNS`; EC2 16, Lambda 4).

- `studio`: the web app's API under `/studio/v1/`, mounted on both tiers. Accounts (bcrypt passwords, session tokens stored as SHA-256, optional invite code), persona projects and their sources (1 MB each, 3 MB per project), training runs that compile a project into a draft version in the registry (async: a Lambda invocation, or a goroutine on EC2; 14-minute limit, one run per user at a time, 10 per day), versions and their status, unit search, a playground (knowledge, chat, streamed on EC2), evaluation, API keys scoped to the user's personas, usage.
- Migration 003 (`users`, `sessions`, `projects`, `sources`, `trainings`). Run `openpersona-cloud registry migrate`.
- `OPENPERSONA_WORKER_FUNCTION` on EC2: jobs and trainings submitted there run on Lambda, so the instance only holds long-lived connections.
- SAM template: a 900 s timeout (training), `ExtractModel`, `EmbedModel` and `StudioInvite` parameters, and an EC2 instance profile allowed to invoke the function.
- EC2 `install.sh`: 2 GB swap, Caddy from its own repository, the Caddyfile host from `DOMAIN`; safe to re-run.

- `openpersona-cloud`: the platform's own command. `serve` is the always-on API server (it was `openpersona serve -cloud`) and now serves gRPC over cleartext HTTP/2 behind Caddy; `registry`, `push`, `pull` and `keys` moved here from the library's CLI.
- The Lambda function serves the API's RPCs over the Connect protocol next to HTTP.

### Changed

- Split out of the library into its own repository (this one, `backend/`), as the module `github.com/VicoAritonang/open-persona-app/backend`. It requires a published version of the library instead of building against a sibling directory.
- `registry` moved here from `go.vicoworks.com/open-persona/registry`; it implements `server.Authenticator`, `server.JobStore` and `server.UsageRecorder` (the library's former `cloud` package). `registry.NewKey`, `HashKey` and `KeyPrefix` replace `cloud.NewKey`, `cloud.HashKey` and `cloud.KeyPrefix`.
- EC2: the systemd unit runs `openpersona-cloud serve -packs ...`; Caddy proxies to it over h2c so gRPC works.

No database migration: the schema and its migrations are unchanged.
