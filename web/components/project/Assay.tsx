"use client";

import { useState } from "react";
import { api, type EvalCase, type EvalResult, type Project } from "@/lib/api";
import { errorText } from "@/lib/hooks";

// The assay: held-out questions, each with the facts a good answer needs.
// A run checks whether those facts reach the prompt (no model call), and
// optionally whether the answer states them.

export function Assay({ project, version, onSaved }: { project: Project; version: string; onSaved: (p: Project) => void }) {
  const [cases, setCases] = useState<{ q: string; expect: string }[]>(
    project.eval.length ? project.eval.map((c) => ({ q: c.q, expect: c.expect.join("\n") })) : [{ q: "", expect: "" }],
  );
  const [res, setRes] = useState<EvalResult>();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();

  const toCases = (): EvalCase[] =>
    cases.map((c) => ({ q: c.q.trim(), expect: c.expect.split("\n").map((x) => x.trim()).filter(Boolean) })).filter((c) => c.q || c.expect.length);

  async function save() {
    setBusy("Saving…");
    try {
      onSaved(await api<Project>(`projects/${project.id}`, { method: "PUT", body: { eval: toCases() } }));
      setMsg({ ok: true, text: "Questions saved. Training also scores them and stores the result in the version." });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
    setBusy("");
  }

  async function run(answers: boolean) {
    setBusy(answers ? "Asking every question…" : "Running the assay…");
    setMsg(undefined);
    try {
      setRes(await api<EvalResult>(`projects/${project.id}/versions/${version}/evaluate`, { body: { cases: toCases(), answers } }));
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
    setBusy("");
  }

  const set = (i: number, k: "q" | "expect", v: string) => setCases((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <p className="muted" style={{ margin: 0, maxWidth: "75ch" }}>
        Write questions the persona must handle, and the exact facts a good answer contains: a number, a deadline, a name. Use
        <span className="mono"> a|b </span> to accept either.
      </p>
      <div className="panel">
        {cases.map((c, i) => {
          const r = res?.results[i];
          const pass = r && !r.missing?.length;
          return (
            <div key={i} style={{ display: "grid", gap: 10, gridTemplateColumns: "28px minmax(0, 1.3fr) minmax(0, 1fr) auto", padding: 14, borderBottom: "1px solid var(--line-soft)", alignItems: "start" }} className="assay-row">
              <span className="label" style={{ paddingTop: 10 }}>Q{i + 1}</span>
              <textarea className="textarea" style={{ minHeight: 64 }} value={c.q} onChange={(e) => set(i, "q", e.target.value)} placeholder="Do Indonesian passports need a visa for Umrah?" aria-label={`Question ${i + 1}`} />
              <div className="stack" style={{ gap: 6 }}>
                <textarea className="textarea mono" style={{ minHeight: 64, fontSize: 13 }} value={c.expect} onChange={(e) => set(i, "expect", e.target.value)} placeholder={"Umrah visa\nNusuk"} aria-label={`Expected facts for question ${i + 1}`} />
                {r && (
                  <span className="label" style={{ color: pass ? "var(--violet)" : "var(--safranin)" }}>
                    {pass ? "all facts reached the prompt" : `missing: ${r.missing?.join(", ")}`}
                    {r.answer_missing?.length ? ` · answer missed ${r.answer_missing.join(", ")}` : ""}
                  </span>
                )}
              </div>
              <button className="btn ghost small" onClick={() => setCases((cs) => cs.filter((_, j) => j !== i))} aria-label={`Remove question ${i + 1}`}>Remove</button>
            </div>
          );
        })}
        <div style={{ padding: 14 }}>
          <button className="btn ghost small" onClick={() => setCases((cs) => [...cs, { q: "", expect: "" }])}>Add question</button>
        </div>
      </div>
      <div className="row">
        <button className="btn" disabled={!!busy} onClick={() => run(false)}>Run assay on {version}</button>
        <button className="btn ghost" disabled={!!busy} onClick={() => run(true)}>Also score the answers</button>
        <button className="btn ghost" disabled={!!busy} onClick={save}>Save questions</button>
      </div>
      {busy && <p className="notice wait" style={{ margin: 0 }}>{busy}</p>}
      {msg && <p className={`notice ${msg.ok ? "ok" : "error"}`} style={{ margin: 0 }}>{msg.text}</p>}
      {res && (
        <div className="panel panel-pad row" style={{ gap: 32 }}>
          <div><div className="display" style={{ fontSize: 30 }}>{res.passed}/{res.cases}</div><div className="label">questions fully covered</div></div>
          <div><div className="display" style={{ fontSize: 30 }}>{Math.round(res.coverage * 100)}%</div><div className="label">expected facts in the prompt</div></div>
          {res.answered && <div><div className="display" style={{ fontSize: 30 }}>{Math.round((res.answer_coverage ?? 0) * 100)}%</div><div className="label">facts stated in answers</div></div>}
        </div>
      )}
      <style>{`@media (max-width: 760px) { .assay-row { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
