"use client";

import { useRef, useState } from "react";
import { api, ago, kb, type Project, type Source } from "@/lib/api";
import { errorText, useAPI } from "@/lib/hooks";

const ACCEPT = ".md,.markdown,.txt,.text";
const MAX_SOURCE = 1 << 20;

export function Sources({ project, onChange, onNext }: { project: Project; onChange: () => void; onNext: () => void }) {
  const { data, refresh } = useAPI<{ sources: Source[]; total_bytes: number; max_bytes: number }>(`projects/${project.id}/sources`);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<Source>();
  const [pasting, setPasting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  async function add(name: string, text: string) {
    await api(`projects/${project.id}/sources`, { body: { name, text } });
  }

  async function upload(files: FileList | File[]) {
    const list = [...files];
    setMsg(undefined);
    let added = 0;
    for (const f of list) {
      if (!/\.(md|markdown|txt|text)$/i.test(f.name)) {
        setMsg({ ok: false, text: `${f.name}: the lab reads Markdown and plain text. Export other formats to .md or .txt first.` });
        continue;
      }
      if (f.size > MAX_SOURCE) {
        setMsg({ ok: false, text: `${f.name} is ${kb(f.size)}; a source holds up to 1 MB. Split it into parts.` });
        continue;
      }
      setBusy(`Adding ${f.name}…`);
      try {
        await add(f.name, await f.text());
        added++;
      } catch (e) {
        setMsg({ ok: false, text: `${f.name}: ${errorText(e)}` });
      }
    }
    setBusy("");
    if (added) {
      setMsg({ ok: true, text: `Added ${added} source${added > 1 ? "s" : ""}.` });
      refresh();
      onChange();
    }
  }

  async function paste(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy("Adding…");
    try {
      await add(String(f.get("name")), String(f.get("text")));
      setPasting(false);
      setMsg({ ok: true, text: "Source added." });
      refresh();
      onChange();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    }
    setBusy("");
  }

  async function remove(s: Source) {
    if (!confirm(`Remove ${s.name}? Versions already trained keep what they learned from it.`)) return;
    try {
      await api(`projects/${project.id}/sources/${s.id}`, { method: "DELETE" });
      if (open?.id === s.id) setOpen(undefined);
      refresh();
      onChange();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
  }

  async function view(s: Source) {
    if (open?.id === s.id) return setOpen(undefined);
    setOpen(await api<Source>(`projects/${project.id}/sources/${s.id}`));
  }

  const used = data?.total_bytes ?? project.source_bytes;
  const max = data?.max_bytes ?? 3 << 20;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div
        className="panel panel-pad"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
        style={{ borderStyle: "dashed", borderColor: over ? "var(--violet)" : undefined, background: over ? "var(--violet-soft)" : undefined, textAlign: "center", padding: 32 }}
      >
        <h3 className="display">Drop Markdown or text files here</h3>
        <p className="muted" style={{ margin: "8px 0 16px" }}>Headings help: each chunk keeps its heading path, so the persona knows where a rule came from.</p>
        <div className="row" style={{ justifyContent: "center" }}>
          <button className="btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>Choose files</button>
          <button className="btn ghost" disabled={!!busy} onClick={() => setPasting((x) => !x)}>Paste text</button>
        </div>
        <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
        <div style={{ maxWidth: 360, margin: "18px auto 0" }}>
          <div className="progress" aria-label="Storage used"><i style={{ width: `${Math.min(100, (100 * used) / max)}%`, background: "var(--violet)" }} /></div>
          <p className="label" style={{ marginTop: 6 }}>{kb(used)} of {kb(max)} used</p>
        </div>
      </div>

      {pasting && (
        <form className="panel panel-pad stack" onSubmit={paste}>
          <label className="field"><span>Name</span><input className="input" name="name" required placeholder="refund-policy.md" /></label>
          <label className="field"><span>Text</span><textarea className="textarea code" name="text" required style={{ minHeight: 220 }} /></label>
          <div className="row">
            <button className="btn" disabled={!!busy}>Add source</button>
            <button type="button" className="btn ghost" onClick={() => setPasting(false)}>Cancel</button>
          </div>
        </form>
      )}
      {busy && <p className="notice wait" style={{ margin: 0 }}>{busy}</p>}
      {msg && <p className={`notice ${msg.ok ? "ok" : "error"}`} style={{ margin: 0 }}>{msg.text}</p>}

      {data && data.sources.length === 0 ? (
        <div className="empty"><p className="muted" style={{ margin: 0 }}>No sources yet. Add the handbooks, policies and notes this persona should know.</p></div>
      ) : (
        <div className="panel scroll-x">
          <table className="table">
            <thead><tr><th className="label">Source</th><th className="label">Size</th><th className="label">Added</th><th /></tr></thead>
            <tbody>
              {data?.sources.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button className="mono" onClick={() => view(s)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontWeight: 600, textAlign: "left" }}>{s.name}</button>
                    {open?.id === s.id ? (
                      <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 360, overflow: "auto", background: "var(--petri)", padding: 12, borderRadius: 6, margin: "10px 0 0" }}>{open.text}</pre>
                    ) : (
                      <p className="faint" style={{ margin: "4px 0 0", fontSize: 13, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{s.preview}</p>
                    )}
                  </td>
                  <td className="mono faint" style={{ whiteSpace: "nowrap" }}>{kb(s.size_bytes)}</td>
                  <td className="faint" style={{ whiteSpace: "nowrap", fontSize: 13 }}>{ago(s.created_at)}</td>
                  <td style={{ textAlign: "right" }}><button className="btn danger small" onClick={() => remove(s)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.sources.length > 0 && <div><button className="btn" onClick={onNext}>Continue to training</button></div>}
    </div>
  );
}
