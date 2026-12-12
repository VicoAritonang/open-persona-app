"use client";

import { useEffect, useState } from "react";
import { Dish } from "@/components/Dish";
import { stain } from "@/components/Microscope";
import { api, ago, type Project, type Training } from "@/lib/api";
import { errorText, useAPI } from "@/lib/hooks";

const STAGE_TEXT: Record<string, string> = {
  queued: "Waiting for a worker",
  extracting: "Reading the sources, chunk by chunk",
  assembling: "Merging units and writing the identity core",
  embedding: "Adding vectors for retrieval by meaning",
  evaluating: "Scoring the held-out questions",
  publishing: "Saving the version as a draft",
  done: "Done",
};

const live = (t?: Training) => t?.status === "queued" || t?.status === "running";

export function Train({ project, onChange, onInspect }: { project: Project; onChange: () => void; onInspect: () => void }) {
  const runs = useAPI<{ trainings: Training[] }>(`projects/${project.id}/trainings`);
  const latest = runs.data?.trainings[0];
  const running = live(latest);
  const current = useAPI<Training>(running && latest ? `projects/${project.id}/trainings/${latest.id}` : null, running ? 2000 : undefined);
  const t = running ? current.data ?? latest : latest;
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // When the run ends, reload the history and the project.
  useEffect(() => {
    if (current.data && !live(current.data)) { runs.refresh(); onChange(); }
  }, [current.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const version = String(new FormData(e.currentTarget).get("version") || "").trim();
    setBusy(true);
    setErr("");
    try {
      await api(`projects/${project.id}/trainings`, { body: version ? { version } : {} });
      await runs.refresh();
      onChange();
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(false);
  }

  const failed = t?.status === "failed";
  const pct = t?.chunks_total ? Math.round((100 * t.chunks_done) / t.chunks_total) : 0;

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div style={{ display: "grid", gap: 32, gridTemplateColumns: "minmax(260px, 420px) minmax(0, 1fr)", alignItems: "start" }} className="train-grid">
        <Dish
          total={t?.chunks_total ?? 0}
          done={t?.chunks_done ?? 0}
          stage={t ? (failed ? "" : t.stage) : ""}
          failed={failed}
          seed={t?.id ?? project.id}
          caption={
            <span className="label">
              {!t ? "a fresh plate" : running ? `${t.chunks_done} / ${t.chunks_total || "?"} chunks` : `${project.id}@${t.version}`}
            </span>
          }
        />
        <div className="stack" style={{ gap: 18 }}>
          {t && running && (
            <div className="panel panel-pad stack">
              <div className="spread">
                <h2 className="display">Training {t.version}</h2>
                <span className="label" style={{ color: "#8a6210" }}>{t.stage}</span>
              </div>
              <p className="muted" style={{ margin: 0 }}>{STAGE_TEXT[t.stage] ?? t.stage}</p>
              <div className="progress"><i style={{ width: `${t.stage === "extracting" ? pct : 100}%` }} /></div>
              <p className="faint" style={{ margin: 0, fontSize: 13 }}>
                You can leave this page; the run continues on the server. It may take up to 14 minutes for large material.
              </p>
            </div>
          )}
          {t && !running && t.status === "succeeded" && t.report && (
            <div className="panel panel-pad stack">
              <div className="spread">
                <h2 className="display">{project.id}@{t.version}</h2>
                <span className="label" style={{ color: "var(--violet)" }}>trained {ago(t.finished_at)}</span>
              </div>
              <div className="row" style={{ gap: 28 }}>
                <Stat n={t.report.units} label="units" />
                <Stat n={t.report.entities} label="tags" />
                <Stat n={t.report.chunks} label="chunks" />
                {t.report.eval && <Stat n={`${t.report.eval.passed}/${t.report.eval.cases}`} label="questions covered" />}
              </div>
              <div className="row" style={{ gap: 8 }}>
                {Object.entries(t.report.by_kind).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                  <span key={k} className="chip"><i className="dot" style={{ background: stain(k) }} />{k} {n}</span>
                ))}
              </div>
              <p className="faint mono" style={{ margin: 0, fontSize: 12 }}>
                {(t.prompt_tokens + t.completion_tokens).toLocaleString()} tokens · saved as a draft
              </p>
              <div><button className="btn" onClick={onInspect}>Inspect this version</button></div>
            </div>
          )}
          {t && failed && (
            <div className="notice error stack" style={{ gap: 6 }}>
              <strong>Training {t.version} failed</strong>
              <span>{t.error}</span>
            </div>
          )}
          {!running && (
            <form className="panel panel-pad stack" onSubmit={start}>
              <h3 className="display">{t ? "Train a new version" : "Start the first training"}</h3>
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                {project.sources
                  ? `Uses the brief, ${project.sources} source${project.sources > 1 ? "s" : ""} and ${project.eval.length} evaluation question${project.eval.length === 1 ? "" : "s"} as they are now. A version never changes once made.`
                  : "Add sources first: the persona learns only from them."}
              </p>
              <label className="field" style={{ maxWidth: 240 }}>
                <span>Version</span>
                <input className="input mono" name="version" placeholder="next patch, automatically" pattern="\d+\.\d+\.\d+(-[0-9A-Za-z.\-]+)?" />
              </label>
              {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}
              <div><button className="btn" disabled={busy || !project.sources}>{busy ? "Starting…" : "Start training"}</button></div>
            </form>
          )}
        </div>
      </div>

      {runs.data && runs.data.trainings.length > 1 && (
        <div className="panel scroll-x">
          <table className="table">
            <thead><tr><th className="label">Version</th><th className="label">Result</th><th className="label">Units</th><th className="label">Tokens</th><th className="label">Started</th></tr></thead>
            <tbody>
              {runs.data.trainings.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.version}</td>
                  <td>
                    <span className="chip"><i className="dot" style={{ background: r.status === "succeeded" ? "var(--violet)" : r.status === "failed" ? "var(--safranin)" : "var(--agar)" }} />{r.status}</span>
                    {r.error && <p className="faint" style={{ margin: "4px 0 0", fontSize: 13 }}>{r.error}</p>}
                  </td>
                  <td className="mono">{r.report?.units ?? "–"}</td>
                  <td className="mono faint">{(r.prompt_tokens + r.completion_tokens).toLocaleString()}</td>
                  <td className="faint" style={{ fontSize: 13 }}>{ago(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <style>{`@media (max-width: 860px) { .train-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function Stat({ n, label }: { n: number | string; label: string }) {
  return (
    <div>
      <div className="display" style={{ fontSize: 30 }}>{n}</div>
      <div className="label">{label}</div>
    </div>
  );
}
