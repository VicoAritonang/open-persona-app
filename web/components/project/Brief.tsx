"use client";

import { useState } from "react";
import { api, type Project, type Spec } from "@/lib/api";
import { errorText } from "@/lib/hooks";

const lines = (s: FormDataEntryValue | null) => String(s ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

export function Brief({ project, onSaved }: { project: Project; onSaved: (p: Project) => void }) {
  const s = project.spec;
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const units = Number(f.get("units")) || undefined;
    const sources = f.get("sources") === "" ? undefined : Number(f.get("sources"));
    const spec: Spec = {
      name: String(f.get("name")),
      role: String(f.get("role")),
      description: String(f.get("description")),
      tone: String(f.get("tone")),
      language: String(f.get("language")),
      expertise: lines(f.get("expertise")),
      boundaries: lines(f.get("boundaries")),
      author: String(f.get("author")) || undefined,
      retrieve: units || sources !== undefined ? { units, sources } : undefined,
    };
    setBusy(true);
    try {
      onSaved(await api<Project>(`projects/${project.id}`, { method: "PUT", body: { spec } }));
      setMsg({ ok: true, text: "Brief saved. The next training uses it." });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
    setBusy(false);
  }

  return (
    <form className="stack" onSubmit={save} style={{ gap: 20, maxWidth: 880 }}>
      <p className="muted" style={{ margin: 0 }}>
        The brief shapes the identity at the top of every prompt. Detailed rules come from the sources, per question.
      </p>
      <div className="panel panel-pad stack">
        <div className="grid-2">
          <label className="field"><span>Name</span><input className="input" name="name" required defaultValue={s.name} /></label>
          <label className="field"><span>Role</span><input className="input" name="role" required defaultValue={s.role} /></label>
        </div>
        <label className="field">
          <span>Description</span>
          <textarea className="textarea" name="description" defaultValue={s.description} placeholder="Whom it serves and what it is responsible for." />
        </label>
        <div className="grid-2">
          <label className="field"><span>Tone</span><input className="input" name="tone" defaultValue={s.tone} placeholder="warm, precise, direct" /></label>
          <label className="field"><span>Answer language</span><input className="input" name="language" defaultValue={s.language} placeholder="Empty: follow the user" /></label>
        </div>
        <div className="grid-2">
          <label className="field">
            <span>Expertise</span>
            <textarea className="textarea" name="expertise" defaultValue={s.expertise?.join("\n")} placeholder={"Visas and entry\nNusuk permits"} />
            <small>One area per line. Questions outside them are out of scope.</small>
          </label>
          <label className="field">
            <span>Boundaries</span>
            <textarea className="textarea" name="boundaries" defaultValue={s.boundaries?.join("\n")} placeholder={"Never give legal advice"} />
            <small>One thing it must never do per line.</small>
          </label>
        </div>
      </div>
      <details className="panel panel-pad">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Retrieval budget and author</summary>
        <div className="grid-2" style={{ marginTop: 16 }}>
          <label className="field">
            <span>Units per prompt</span>
            <input className="input" name="units" type="number" min={1} max={100} defaultValue={s.retrieve?.units} placeholder="8" />
            <small>A broad persona needs more: one question can touch several topics.</small>
          </label>
          <label className="field">
            <span>Source excerpts per prompt</span>
            <input className="input" name="sources" type="number" min={-1} max={20} defaultValue={s.retrieve?.sources} placeholder="2" />
            <small>-1 for none.</small>
          </label>
          <label className="field"><span>Author</span><input className="input" name="author" defaultValue={s.author} placeholder="Your name or team" /></label>
        </div>
      </details>
      {msg && <p className={`notice ${msg.ok ? "ok" : "error"}`} style={{ margin: 0 }}>{msg.text}</p>}
      <div><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save brief"}</button></div>
    </form>
  );
}
