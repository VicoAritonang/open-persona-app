"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Specimen, stateOf } from "@/components/Specimen";
import { api, type Project } from "@/lib/api";
import { errorText, useAPI } from "@/lib/hooks";

export default function Personas() {
  const { data, error } = useAPI<{ projects: Project[] }>("projects", 5000);
  const [creating, setCreating] = useState(false);
  const projects = data?.projects;
  const growing = projects?.filter((p) => stateOf(p) === "growing").length ?? 0;

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="spread">
        <div>
          <p className="label">Your bench</p>
          <h1 className="display" style={{ fontSize: 40 }}>Personas</h1>
        </div>
        {!creating && <button className="btn" onClick={() => setCreating(true)}>New persona</button>}
      </div>
      {growing > 0 && <p className="notice wait" style={{ margin: 0 }}>{growing} persona{growing > 1 ? "s are" : " is"} training. This page updates on its own.</p>}
      {error && <p className="notice error">{error}</p>}
      {creating && <NewPersona onCancel={() => setCreating(false)} />}
      {projects && projects.length === 0 && !creating && (
        <div className="empty stack" style={{ justifyItems: "center" }}>
          <h2 className="display">An empty bench</h2>
          <p className="muted" style={{ margin: 0, maxWidth: "46ch" }}>
            A persona starts as a brief: who it is, whom it serves, and what it must never do. Then you add the material it learns from.
          </p>
          <button className="btn" onClick={() => setCreating(true)}>New persona</button>
        </div>
      )}
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))" }}>
        {projects?.map((p) => <Specimen key={p.id} p={p} />)}
      </div>
    </div>
  );
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);

function NewPersona({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [touched, setTouched] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setErr("");
    try {
      const p = await api<Project>("projects", {
        body: {
          id: touched ? id : slug(name),
          spec: { name, role: f.get("role"), description: f.get("description") || undefined, language: f.get("language") || undefined },
        },
      });
      router.push(`/lab/${p.id}`);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  }

  return (
    <form className="panel panel-pad stack" onSubmit={submit}>
      <div className="spread">
        <h2 className="display">New persona</h2>
        <span className="label">the brief; you can change it later</span>
      </div>
      <div className="grid-2">
        <label className="field">
          <span>Name</span>
          <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Rafiq" autoFocus />
        </label>
        <label className="field">
          <span>Persona id</span>
          <input className="input mono" required pattern="[a-z0-9][a-z0-9-]{0,62}" value={touched ? id : slug(name)}
            onChange={(e) => { setTouched(true); setId(e.target.value); }} placeholder="rafiq" />
          <small>How your agents ask for it. Lowercase letters, digits and hyphens; it cannot change.</small>
        </label>
        <label className="field">
          <span>Role</span>
          <input className="input" name="role" required placeholder="Umrah and Saudi travel planner" />
        </label>
        <label className="field">
          <span>Answer language</span>
          <input className="input" name="language" placeholder="Leave empty to follow the user" />
        </label>
      </div>
      <label className="field">
        <span>Description</span>
        <textarea className="textarea" name="description" placeholder="Whom it serves and what it is responsible for." />
      </label>
      {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}
      <div className="row">
        <button className="btn" disabled={busy}>{busy ? "Creating…" : "Create persona"}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
