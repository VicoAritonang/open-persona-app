"use client";

import { useMemo, useState } from "react";
import { KINDS, Microscope, stain } from "@/components/Microscope";
import type { Project, Unit } from "@/lib/api";
import { useAPI } from "@/lib/hooks";

export function Inspect({ project, version }: { project: Project; version: string }) {
  const { data, error } = useAPI<{ units: Unit[]; total: number }>(`projects/${project.id}/versions/${version}/units?limit=5000`);
  const core = useAPI<{ core: string }>(`projects/${project.id}/versions/${version}`);
  const [sel, setSel] = useState<Unit>();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>();

  const units = data?.units ?? [];
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const u of units) m[u.kind] = (m[u.kind] ?? 0) + 1;
    return m;
  }, [units]);
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return units.filter((u) => (!kind || u.kind === kind) && (!needle || u.title.toLowerCase().includes(needle) || u.body.toLowerCase().includes(needle) || u.tags.some((t) => t.toLowerCase().includes(needle))));
  }, [units, q, kind]);
  const highlight = useMemo(() => (q || kind ? new Set(matches.map((u) => u.id)) : undefined), [matches, q, kind]);

  if (error) return <p className="notice error">{error}</p>;
  if (!data) return <p className="label">Preparing the slide…</p>;

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div style={{ display: "grid", gap: 28, gridTemplateColumns: "minmax(0, 1.15fr) minmax(300px, 0.85fr)", alignItems: "start" }} className="inspect-grid">
        <div className="stack">
          <Microscope units={units} selected={sel?.id} onSelect={setSel} highlight={highlight} />
          <div className="row" style={{ justifyContent: "center", gap: 6 }}>
            {KINDS.filter((k) => counts[k]).map((k) => (
              <button key={k} className="chip" onClick={() => setKind(kind === k ? undefined : k)}
                style={{ cursor: "pointer", borderColor: kind === k ? "var(--ink)" : undefined }} aria-pressed={kind === k}>
                <i className="dot" style={{ background: stain(k) }} />{k} <span className="faint">{counts[k]}</span>
              </button>
            ))}
            <span className="chip"><i className="dot" style={{ background: "var(--k-entity)", width: 5, height: 5 }} />shared tag</span>
          </div>
        </div>

        <div className="stack">
          {sel ? (
            <article className="panel panel-pad stack" style={{ gap: 10, borderTop: `4px solid ${stain(sel.kind)}` }}>
              <div className="spread">
                <span className="label" style={{ color: stain(sel.kind) }}>{sel.kind}</span>
                <button className="btn ghost small" onClick={() => setSel(undefined)}>Close</button>
              </div>
              <h3 className="display">{sel.title}</h3>
              <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{sel.body}</p>
              <div className="row" style={{ gap: 6 }}>{sel.tags.map((t) => <span key={t} className="chip mono">{t}</span>)}</div>
            </article>
          ) : (
            <div className="panel panel-pad stack" style={{ gap: 8 }}>
              <span className="label">Identity core · always in the prompt</span>
              <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14 }}>{core.data?.core ?? "…"}</p>
            </div>
          )}
          <input className="input" placeholder={`Search ${data.total} units`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search units" />
          <div className="panel" style={{ maxHeight: 520, overflow: "auto" }}>
            {matches.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>No unit matches. Try another word, or clear the filter.</p>}
            {matches.slice(0, 300).map((u) => (
              <button key={u.id} onClick={() => setSel(u)}
                style={{ display: "grid", gap: 2, width: "100%", textAlign: "left", padding: "10px 14px", border: 0, borderBottom: "1px solid var(--line-soft)", cursor: "pointer",
                  background: sel?.id === u.id ? "var(--violet-soft)" : "transparent" }}>
                <span className="row" style={{ gap: 8 }}><i className="dot" style={{ background: stain(u.kind) }} /><strong style={{ fontSize: 14 }}>{u.title}</strong></span>
                <span className="faint" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.body}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 960px) { .inspect-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
