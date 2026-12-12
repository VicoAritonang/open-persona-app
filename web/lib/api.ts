// The studio API as the browser sees it: /api/studio/* (see app/api).

export type Spec = {
  id?: string;
  name: string;
  role: string;
  description?: string;
  expertise?: string[];
  tone?: string;
  language?: string;
  boundaries?: string[];
  author?: string;
  retrieve?: { units?: number; sources?: number };
};

export type EvalCase = { q: string; expect: string[] };

export type Training = {
  id: string;
  project_id: string;
  version: string;
  status: "queued" | "running" | "succeeded" | "failed";
  stage: string;
  chunks_total: number;
  chunks_done: number;
  report?: { sources: number; chunks: number; units: number; entities: number; by_kind: Record<string, number>; eval?: EvalSummary };
  error?: string;
  prompt_tokens: number;
  completion_tokens: number;
  created_at: string;
  started_at?: string;
  finished_at?: string;
};

export type EvalSummary = { cases: number; passed: number; coverage: number };

export type Project = {
  id: string;
  spec: Spec;
  eval: EvalCase[];
  sources: number;
  source_bytes: number;
  latest_version?: string;
  versions: number;
  last_training?: Training;
  created_at: string;
  updated_at: string;
};

export type Source = { id: string; name: string; size_bytes: number; preview?: string; text?: string; created_at: string };

export type Version = {
  persona_id: string;
  version: string;
  status: "draft" | "published" | "deprecated" | "yanked";
  sha256: string;
  size_bytes: number;
  spec: Spec;
  embed_model?: string;
  train_model?: string;
  eval?: EvalSummary;
  trained_at: string;
  published_at: string;
  notes?: string;
};

export type Unit = { id: number; kind: string; title: string; body: string; tags: string[] };

export type Item = { kind: string; title: string; body: string; score: number; channels?: string[] };
export type Knowledge = { units: Item[]; sources: Item[]; text: string };

export type EvalResult = {
  cases: number;
  passed: number;
  coverage: number;
  answered?: boolean;
  answer_passed?: number;
  answer_coverage?: number;
  results: { q: string; missing?: string[]; top_units?: string[]; answer?: string; answer_missing?: string[] }[];
};

export type Key = {
  id: string;
  prefix: string;
  name: string;
  personas: string[];
  scopes: string[];
  created_at: string;
  last_used_at?: string;
  revoked_at?: string;
};

export type User = { id: string; email: string; name: string; created_at: string };

export class APIError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) {
      location.href = "/login?next=" + encodeURIComponent(location.pathname);
    }
    throw new APIError(res.status, body.code ?? "internal", body.error ?? `request failed (${res.status})`);
  }
  return body as T;
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api/studio/${path}`, {
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"),
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  return parse<T>(res);
}

export async function auth(action: "signup" | "login" | "logout", body?: unknown): Promise<{ user: User } | undefined> {
  const res = await fetch(`/api/auth/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return parse(res);
}

/** Reads a server-sent event stream: delta events, then done or error. */
export async function stream(
  path: string,
  body: unknown,
  on: { delta: (text: string) => void; done: (data: any) => void },
  signal?: AbortSignal,
) {
  const res = await fetch(`/api/studio/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) return parse(res);
  if (!res.headers.get("content-type")?.includes("text/event-stream")) {
    on.done(await res.json()); // a host that cannot stream answers in one piece
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!event || data === undefined) continue;
      const v = JSON.parse(data);
      if (event === "delta") on.delta(v.text);
      else if (event === "done") on.done(v);
      else if (event === "error") throw new APIError(502, v.code, v.error);
    }
  }
}

export const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1 << 20)).toFixed(2)} MB`);

export function ago(iso?: string) {
  if (!iso) return "";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
