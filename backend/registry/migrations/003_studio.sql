-- OpenPersona Studio: the web app's accounts, persona projects, their
-- training material, and training runs. A project's id is the persona id it
-- publishes to the registry; personas.owner holds the user id.
-- {{schema}} is replaced with the configured schema name.

CREATE TABLE {{schema}}.users (
  id            text PRIMARY KEY,
  email         text NOT NULL,
  name          text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email ON {{schema}}.users (lower(email));

-- A signed-in browser session. Only the SHA-256 of the token is stored.
CREATE TABLE {{schema}}.sessions (
  token_sha256 text PRIMARY KEY CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  user_id      text NOT NULL REFERENCES {{schema}}.users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user ON {{schema}}.sessions (user_id);

-- A persona being built: its brief (persona.Spec without id and version)
-- and its held-out question set (persona.EvalCase list).
CREATE TABLE {{schema}}.projects (
  id         text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  user_id    text NOT NULL REFERENCES {{schema}}.users(id) ON DELETE CASCADE,
  spec       jsonb NOT NULL,
  eval       jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_user ON {{schema}}.projects (user_id, updated_at DESC);

-- One training document (Markdown or plain text).
CREATE TABLE {{schema}}.sources (
  id         text PRIMARY KEY,
  project_id text NOT NULL REFERENCES {{schema}}.projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  body       text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sources_project ON {{schema}}.sources (project_id, created_at);

-- A training run: compiles the project's sources into project@version,
-- pushed to the registry as a draft. Runs on Lambda (an async invocation)
-- or in a worker goroutine.
CREATE TABLE {{schema}}.trainings (
  id                text PRIMARY KEY,
  project_id        text NOT NULL REFERENCES {{schema}}.projects(id) ON DELETE CASCADE,
  user_id           text NOT NULL,
  version           text NOT NULL,
  status            text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  stage             text NOT NULL DEFAULT '',
  chunks_total      integer NOT NULL DEFAULT 0,
  chunks_done       integer NOT NULL DEFAULT 0,
  report            jsonb,
  error             text,
  prompt_tokens     bigint NOT NULL DEFAULT 0,
  completion_tokens bigint NOT NULL DEFAULT 0,
  attempts          integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  started_at        timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz
);
CREATE INDEX trainings_project ON {{schema}}.trainings (project_id, created_at DESC);
CREATE INDEX trainings_user ON {{schema}}.trainings (user_id, created_at DESC);
