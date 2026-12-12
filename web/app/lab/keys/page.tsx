"use client";

import { useMemo, useState } from "react";
import { api, ago, type Key, type Project } from "@/lib/api";
import { errorText, useAPI } from "@/lib/hooks";

const SCOPE_TEXT: Record<string, string> = {
  knowledge: "Retrieve knowledge (no model call)",
  chat: "Answers as the persona, streaming and jobs",
  download: "Download the pack to run it locally",
};

type UsageRow = { day: string; persona: string; op: string; events: number; prompt_tokens: number; completion_tokens: number };

export default function Keys() {
  const keys = useAPI<{ keys: Key[]; scopes: string[] }>("keys");
  const projects = useAPI<{ projects: Project[] }>("projects");
  const usage = useAPI<{ usage: UsageRow[] }>("usage?days=30");
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const [err, setErr] = useState("");

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErr("");
    try {
      const r = await api<{ key: string }>("keys", {
        body: { name: f.get("name"), personas: f.getAll("personas"), scopes: f.getAll("scopes") },
      });
      setFresh(r.key);
      setCreating(false);
      keys.refresh();
    } catch (e) {
      setErr(errorText(e));
    }
  }

  async function revoke(k: Key) {
    if (!confirm(`Revoke "${k.name || k.prefix}"? Agents using it stop working at once.`)) return;
    try {
      await api(`keys/${k.id}`, { method: "DELETE" });
      keys.refresh();
    } catch (e) {
      setErr(errorText(e));
    }
  }

  const totals = useMemo(() => {
    const m = new Map<string, { events: number; tokens: number }>();
    for (const r of usage.data?.usage ?? []) {
      const t = m.get(r.persona) ?? { events: 0, tokens: 0 };
      t.events += r.events;
      t.tokens += r.prompt_tokens + r.completion_tokens;
      m.set(r.persona, t);
    }
    return [...m.entries()];
  }, [usage.data]);

  const mine = projects.data?.projects ?? [];

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="spread">
        <div>
          <p className="label">Access</p>
          <h1 className="display" style={{ fontSize: 40 }}>API keys</h1>
        </div>
        {!creating && <button className="btn" onClick={() => { setCreating(true); setFresh(undefined); }}>Create key</button>}
      </div>
      <p className="muted" style={{ margin: 0, maxWidth: "70ch" }}>
        Your agents' backends use a key to reach published personas. Keep keys on the server side: a browser or a mobile app should never hold one.
      </p>

      {fresh && (
        <div className="notice ok stack" style={{ gap: 8 }}>
          <strong>Copy the key now. It is shown only once.</strong>
          <code className="mono" style={{ wordBreak: "break-all", background: "#fff", padding: "8px 10px", borderRadius: 6 }}>{fresh}</code>
          <div><button className="btn small" onClick={() => navigator.clipboard.writeText(fresh)}>Copy key</button></div>
        </div>
      )}
      {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}

      {creating && (
        <form className="panel panel-pad stack" onSubmit={create}>
          <label className="field" style={{ maxWidth: 420 }}>
            <span>Name</span>
            <input className="input" name="name" required placeholder="production backend" autoFocus />
          </label>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <span>Personas</span>
            {mine.length === 0 && <small>Create a persona first.</small>}
            <div className="row">
              {mine.map((p) => (
                <label key={p.id} className="chip" style={{ cursor: "pointer", padding: "6px 10px" }}>
                  <input type="checkbox" name="personas" value={p.id} defaultChecked={mine.length === 1} /> <span className="mono">{p.id}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <span>What it may do</span>
            <div className="stack" style={{ gap: 6 }}>
              {(keys.data?.scopes ?? ["knowledge", "chat", "download"]).map((s) => (
                <label key={s} className="row" style={{ gap: 8, cursor: "pointer" }}>
                  <input type="checkbox" name="scopes" value={s} defaultChecked={s === "knowledge"} />
                  <span className="mono">{s}</span> <span className="faint" style={{ fontSize: 13 }}>{SCOPE_TEXT[s]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row">
            <button className="btn">Create key</button>
            <button type="button" className="btn ghost" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </form>
      )}

      {keys.data && keys.data.keys.length === 0 && !creating ? (
        <div className="empty"><p className="muted" style={{ margin: 0 }}>No keys yet. Publish a persona, then create a key for the backend that calls it.</p></div>
      ) : (
        <div className="panel scroll-x">
          <table className="table">
            <thead><tr><th className="label">Key</th><th className="label">Personas</th><th className="label">Scopes</th><th className="label">Last used</th><th /></tr></thead>
            <tbody>
              {keys.data?.keys.map((k) => (
                <tr key={k.id} style={{ opacity: k.revoked_at ? 0.5 : 1 }}>
                  <td><strong>{k.name || "unnamed"}</strong><div className="mono faint" style={{ fontSize: 12 }}>{k.prefix}…</div></td>
                  <td className="mono" style={{ fontSize: 13 }}>{k.personas.join(", ")}</td>
                  <td className="mono faint" style={{ fontSize: 13 }}>{k.scopes.join(", ")}</td>
                  <td className="faint" style={{ fontSize: 13 }}>{k.revoked_at ? `revoked ${ago(k.revoked_at)}` : k.last_used_at ? ago(k.last_used_at) : "never"}</td>
                  <td style={{ textAlign: "right" }}>{!k.revoked_at && <button className="btn danger small" onClick={() => revoke(k)}>Revoke</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="stack">
        <div className="spread"><h2 className="display">Usage</h2><span className="label">last 30 days</span></div>
        {totals.length === 0 ? (
          <p className="faint" style={{ margin: 0 }}>No calls yet.</p>
        ) : (
          <div className="row" style={{ gap: 16 }}>
            {totals.map(([persona, t]) => (
              <div key={persona} className="panel panel-pad" style={{ minWidth: 200 }}>
                <span className="label">{persona}</span>
                <div className="display" style={{ fontSize: 28, marginTop: 6 }}>{t.events.toLocaleString()}</div>
                <div className="faint mono" style={{ fontSize: 12 }}>calls · {t.tokens.toLocaleString()} tokens</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
