"use client";

import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { stain } from "@/components/Microscope";
import { api, stream, type Knowledge, type Project } from "@/lib/api";
import { errorText } from "@/lib/hooks";

type Msg = { role: "user" | "assistant"; content: string };

// How a unit was found: by its words, through the graph, or by meaning.
function channels(list: string[] = []) {
  const found = new Set<string>();
  for (const c of list) found.add(c.includes("vector") ? "meaning" : c === "graph" ? "graph" : "words");
  return [...found].join(" + ");
}

// Talk to a version (drafts too) and see which knowledge each answer used.
export function Playground({ project, version }: { project: Project; version: string }) {
  const [mode, setMode] = useState<"chat" | "knowledge">("chat");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [used, setUsed] = useState<Knowledge>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const abort = useRef<AbortController>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { setMsgs([]); setUsed(undefined); }, [version]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs]);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get("text") ?? "").trim();
    if (!text || busy) return;
    form.reset();
    setErr("");
    setBusy(true);
    if (mode === "knowledge") {
      try {
        setUsed(await api<Knowledge>(`projects/${project.id}/versions/${version}/knowledge`, { body: { query: text } }));
        setMsgs([{ role: "user", content: text }]);
      } catch (e) {
        setErr(errorText(e));
      }
      setBusy(false);
      return;
    }
    const history: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    abort.current = new AbortController();
    try {
      await stream(`projects/${project.id}/versions/${version}/chat`, { messages: history, stream: true }, {
        delta: (d) => setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: m[m.length - 1].content + d }]),
        done: (r) => {
          setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: r.content }]);
          setUsed(r.knowledge);
        },
      }, abort.current.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setErr(errorText(e));
        setMsgs((m) => (m.at(-1)?.content ? m : m.slice(0, -1)));
      }
    }
    setBusy(false);
  }

  return (
    <div style={{ display: "grid", gap: 24, gridTemplateColumns: "minmax(0, 1.2fr) minmax(280px, 0.8fr)", alignItems: "start" }} className="play-grid">
      <div className="stack">
        <div className="row" role="radiogroup" aria-label="Mode">
          {(["chat", "knowledge"] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} className={`btn small ${mode === m ? "" : "ghost"}`} onClick={() => { setMode(m); setMsgs([]); setUsed(undefined); }}>
              {m === "chat" ? "Chat as the persona" : "Retrieve knowledge only"}
            </button>
          ))}
        </div>
        <div className="panel panel-pad" style={{ minHeight: 380, display: "grid", gap: 12, alignContent: "start" }}>
          {msgs.length === 0 && (
            <p className="muted" style={{ margin: 0 }}>
              {mode === "chat"
                ? `Ask ${project.spec.name} something a customer would. Answers stream from version ${version}.`
                : "Type a question to see exactly what an agent's knowledge tool would receive. No model is called."}
            </p>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`bubble ${m.role === "user" ? "user" : "persona"}`}>
              {m.role === "assistant" && m.content ? <Markdown text={m.content} /> : m.content || <span className="faint">…</span>}
            </div>
          ))}
          <div ref={end} />
        </div>
        {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}
        <form onSubmit={send} className="row" style={{ flexWrap: "nowrap" }}>
          <input className="input" name="text" placeholder={mode === "chat" ? "Ask a question" : "Search the knowledge"} autoComplete="off" aria-label="Message" />
          {busy && mode === "chat" ? (
            <button type="button" className="btn ghost" onClick={() => abort.current?.abort()}>Stop</button>
          ) : (
            <button className="btn" disabled={busy}>{mode === "chat" ? "Send" : "Retrieve"}</button>
          )}
          {mode === "chat" && msgs.length > 0 && !busy && <button type="button" className="btn ghost" onClick={() => { setMsgs([]); setUsed(undefined); }}>Clear</button>}
        </form>
      </div>
      <aside className="stack" style={{ gap: 10 }}>
        <span className="label">Knowledge in the prompt</span>
        {!used && <p className="faint" style={{ margin: 0, fontSize: 14 }}>The units and excerpts behind the last answer appear here, most relevant first.</p>}
        {used?.units.map((u, i) => (
          <details key={i} className="panel" style={{ padding: "10px 12px", borderLeft: `3px solid ${stain(u.kind)}` }}>
            <summary style={{ cursor: "pointer", fontSize: 14 }}>
              <strong>{u.title}</strong> <span className="label">{u.kind} · {channels(u.channels)}</span>
            </summary>
            <p style={{ margin: "8px 0 0", fontSize: 14, whiteSpace: "pre-wrap" }}>{u.body}</p>
          </details>
        ))}
        {used?.sources.map((s, i) => (
          <details key={`s${i}`} className="panel" style={{ padding: "10px 12px", borderLeft: "3px dashed var(--ink-3)" }}>
            <summary style={{ cursor: "pointer", fontSize: 14 }}><strong>{s.title}</strong> <span className="label">source excerpt</span></summary>
            <p className="mono" style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", fontSize: 12 }}>{s.body.slice(0, 1600)}</p>
          </details>
        ))}
      </aside>
      <style>{`@media (max-width: 900px) { .play-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
