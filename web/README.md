# OpenPersona Lab (web)

The web app where people build personas: write the brief, add their documents, train a knowledge graph, inspect what it learned, test it, publish it, and create API keys for their agents. Next.js (App Router), deployed on Vercel.

| Station | What the user does | Backend (`/studio/v1/...`) |
|---|---|---|
| 1 Brief | name, role, tone, language, expertise, boundaries, retrieval budget | `PUT projects/{id}` |
| 2 Sources | upload `.md` / `.txt` or paste text (1 MB per source, 3 MB per persona) | `projects/{id}/sources` |
| 3 Train | start a run, watch it on the petri dish (one colony per chunk) | `POST projects/{id}/trainings` (a Lambda job), polled |
| 4 Inspect | the graph under the microscope (units stained by kind, linked through shared tags), search units, the identity core | `GET .../versions/{v}/units` |
| 5 Assay | held-out questions and the facts a good answer needs; score retrieval, optionally the answers | `POST .../versions/{v}/evaluate` |
| 6 Playground | chat as the persona (streamed from EC2) or see the raw knowledge | `POST .../versions/{v}/chat`, `.../knowledge` |
| 7 Publish | draft → published / deprecated / yanked; snippets for Go, HTTP, MCP | `POST .../versions/{v}/status` |
| API keys | keys scoped to the user's personas and to knowledge, chat or download; usage | `keys`, `usage` |
| Status (`/status`, public) | each tier's `/health`, refreshed every 15 s | `GET /health` on the API and streaming hosts, via `/api/health` |

## Public pages (dark site)

| Path | What |
|---|---|
| `/` | Hero on the particle field (`components/site/ParticleDrift.tsx`), then the explainer film (`components/site/Film.tsx`): six scroll-scrubbed chapters on one sticky SVG stage, with a subtitle line per beat |
| `/hub`, `/hub/[id]` | The Hub, hardcoded in `lib/site.ts`: Indonesian Law (trained pack) and the library's Kora and Fina recipes. A persona page has its card, benchmark (every graded answer, from `public/hub/indonesian-law/benchmark.json`), files and snippets |
| `/local` | Running the lab with Docker, a pack with the library, training from the CLI |

Anything that needs the hosted service (the lab, API keys, "try it in the cloud") goes through the cloud gate (`components/site/CloudGate.tsx`): it asks `/api/cloud`, goes on when the backend answers, and otherwise says the service is switched off and points to `/local`. Set `OPENPERSONA_CLOUD=off` to show the notice without probing. `public/hub/indonesian-law/` is generated from `law/` (spec, evals, bench-1 answers); the 683 MB pack itself is a GitHub release asset (`PACK_URL`).

## How it talks to the backend

```
browser ──► Vercel (this app)
             ├─ /api/auth/*        sign-up, sign-in, sign-out: keeps the session in an httpOnly cookie
             └─ /api/studio/*      forwards to the studio API with the session as the bearer token
                   ├─ .../chat  ──► OPENPERSONA_STREAM_URL (EC2): server-sent events passed through
                   └─ the rest  ──► OPENPERSONA_API_URL (Lambda Function URL)
```

The browser never sees a session token or an API key; only the route handlers do.

## Develop

To run it with its backend and a database in Docker, see `../docker-compose.yml` (`web/Dockerfile` builds the standalone server).

```sh
cp .env.example .env.local     # point both URLs at a running backend
npm install
npm run dev                    # http://localhost:3000
npm run build && npm run typecheck
```

## Deploy on Vercel

`vercel.json` pins the functions to `sin1` (Singapore), next to Lambda, EC2 and Neon in `ap-southeast-1`; Vercel's default (US East) would add a Pacific round trip to every call. `.env.production` holds the production hosts (none is secret), so a build works without dashboard settings; variables set in Vercel override it.

1. Import the repository and set **Root Directory** to `web` (when deploying with `vercel` from inside `web/`, `.` is right).
2. Environment variables (Production and Preview):

   | Variable | Value |
   |---|---|
   | `OPENPERSONA_API_URL` | the Lambda Function URL (until it is deployed: the EC2 host) |
   | `OPENPERSONA_STREAM_URL` | the EC2 host, `https://stream.open-persona.vicoworks.com` |
   | `NEXT_PUBLIC_OPENPERSONA_API_URL` | the public API URL shown in snippets |
   | `NEXT_PUBLIC_OPENPERSONA_STREAM_URL` | the public streaming URL shown in snippets |

3. Add the domain (`open-persona.vicoworks.com`) in Vercel and its CNAME at the DNS provider.

Sign-up asks for the invite code set as `OPENPERSONA_STUDIO_INVITE` on the backend.

## Design

A microbiology bench. Petri white (`#F2F5F6`), notebook ink (`#13212C`), crystal violet (`#5B3FD1`, the Gram stain) as the one accent, agar amber (`#E3B04B`) for a run that is growing, safranin (`#C8385A`) for failure. Each knowledge kind has its own stain (principle violet, rule safranin, procedure methylene blue, concept malachite green, reference iodine, example eosin). Type: Martian Mono, wide for headings and narrow for labels; Instrument Sans for text. The signature is the petri dish (`components/Dish.tsx`) and the microscope (`components/Microscope.tsx`).
