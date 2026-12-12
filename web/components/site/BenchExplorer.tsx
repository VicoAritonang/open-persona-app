"use client";

import { useEffect, useMemo, useState } from "react";

// Every answer of the held-out benchmark (arm A from bench-3 on this pack, D and B from bench-1), as graded: pick a case,
// read what each arm answered and why it got its grade.

type Arm = { model: string; answer: string; queries: string[]; score: number | null; note: string; cost: number; latency: number | null };
type Case = { id: string; domain: string; kind: string; q: string; reference: string; gold: string[]; arms: Partial<Record<"A" | "B" | "D", Arm>> };
type Bench = { run: string; grader: string; scale: string; cases: Case[] };

const ARMS = [
  { id: "A", name: "gpt-4o-mini + Indonesian Law pack", color: "var(--acc)" },
  { id: "D", name: "gpt-4o-mini + raw-chunk RAG", color: "var(--fg-3)" },
  { id: "B", name: "gpt-5, no graph", color: "var(--bad)" },
] as const;

const FILTERS = [
  { id: "all", label: "All 40" },
  { id: "b", label: "The 8 with gpt-5" },
  { id: "a-wins", label: "Graph beats RAG" },
  { id: "d-wins", label: "RAG beats graph" },
] as const;

export function BenchExplorer() {
  const [data, setData] = useState<Bench | null>(null);
  const [err, setErr] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("b");
  const [sel, setSel] = useState("HO01");

  useEffect(() => {
    fetch("/hub/indonesian-law/benchmark.json")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setErr(true));
  }, []);

  const list = useMemo(() => {
    if (!data) return [];
    return data.cases.filter((c) => {
      const a = c.arms.A?.score ?? -1;
      const d = c.arms.D?.score ?? -1;
      if (filter === "b") return Boolean(c.arms.B);
      if (filter === "a-wins") return a > d;
      if (filter === "d-wins") return d > a;
      return true;
    });
  }, [data, filter]);

  const cur = data?.cases.find((c) => c.id === sel) ?? list[0];

  if (err) return <p className="soft">The benchmark file did not load. It is also downloadable from the Files tab.</p>;
  if (!data || !cur) return <div className="card soft">Loading 88 graded answers…</div>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="filters" role="group" aria-label="Which cases">
        {FILTERS.map((f) => (
          <button key={f.id} aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); }}>{f.label}</button>
        ))}
      </div>
      <div className="ex-grid">
        <div className="qlist" role="listbox" aria-label="Cases">
          {list.map((c) => (
            <button key={c.id} className="qitem" aria-pressed={c.id === cur.id} onClick={() => setSel(c.id)}>
              <span className="qid">{c.id}</span>
              <span className="qtext">{c.q}</span>
              <span className="pips">
                {ARMS.map((a) => {
                  const s = c.arms[a.id]?.score;
                  return <span key={a.id} className="pip" data-s={s ?? "-"} title={`${a.name}: ${s ?? "not run"}`}>{a.id}</span>;
                })}
              </span>
            </button>
          ))}
        </div>
        <div className="answers">
          <div className="card" style={{ padding: 20 }}>
            <div className="tags" style={{ marginBottom: 10 }}>
              <span className="tag k">{cur.id}</span>
              <span className="tag">{cur.domain}</span>
              <span className="tag">{cur.kind}</span>
            </div>
            <p style={{ margin: "0 0 14px", fontSize: 16, color: "var(--fg)" }}>{cur.q}</p>
            <p className="soft" style={{ margin: 0, fontSize: 14 }}>
              <b style={{ color: "var(--fg-2)" }}>Key:</b> {cur.reference}
            </p>
            {cur.gold.length > 0 && (
              <div className="tags" style={{ marginTop: 10 }}>
                {cur.gold.map((g) => <span key={g} className="tag">{g}</span>)}
              </div>
            )}
          </div>
          {ARMS.map((a) => {
            const r = cur.arms[a.id];
            if (!r) return null;
            return (
              <div key={a.id} className="answer">
                <div className="answer-head">
                  <span className="pip" data-s={r.score ?? "-"}>{r.score ?? "–"}</span>
                  <b>{a.name}</b>
                  <span className="faint2" style={{ marginLeft: "auto" }}>
                    ${r.cost.toFixed(4)}{r.latency ? ` · ${r.latency.toFixed(0)} s` : ""}{r.queries.length ? ` · ${r.queries.length} retrievals` : ""}
                  </span>
                </div>
                <div className="answer-body">{r.answer}</div>
                {r.note && <div className="answer-note"><b style={{ color: "var(--fg)" }}>Grader:</b> {r.note}</div>}
              </div>
            );
          })}
        </div>
      </div>
      <p className="faint2" style={{ margin: 0, fontSize: 13 }}>
        Grades: 2 = the core is right, 1 = partly right or an important wrong claim, 0 = wrong. Graded by Claude Opus 5.5 in Claude Code sessions (D and B on 2026-12-07, A on 2026-12-12, with an earlier run's grades in view) against keys checked in the statute texts; one grader, not yet calibrated against a human. Answers and grader notes are in Indonesian, as asked.
      </p>
    </div>
  );
}
