"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ago, kb, type Project, type Version } from "@/lib/api";
import { errorText } from "@/lib/hooks";

const API = process.env.NEXT_PUBLIC_OPENPERSONA_API_URL || "https://api.example.com";
const STREAM = process.env.NEXT_PUBLIC_OPENPERSONA_STREAM_URL || API;

const STATUS_TEXT: Record<Version["status"], string> = {
  draft: "Only you can use it, in the lab.",
  published: "Served to your API keys. The highest published version is the latest.",
  deprecated: "Still downloadable by exact version, never the latest.",
  yanked: "Refused everywhere.",
};

export function Publish({ project, versions, onChange }: { project: Project; versions: Version[]; onChange: () => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  async function setStatus(v: Version, status: Version["status"]) {
    if (status === "yanked" && !confirm(`Yank ${project.id}@${v.version}? Agents using it will get errors.`)) return;
    setBusy(v.version);
    setErr("");
    try {
      await api(`projects/${project.id}/versions/${v.version}/status`, { body: { status } });
      onChange();
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy("");
  }

  return (
    <div className="stack" style={{ gap: 24 }}>
      {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}
      {versions.length === 0 ? (
        <div className="empty"><p className="muted" style={{ margin: 0 }}>Train a version first; it arrives here as a draft.</p></div>
      ) : (
        <div className="panel scroll-x">
          <table className="table">
            <thead><tr><th className="label">Version</th><th className="label">State</th><th className="label">Assay</th><th className="label">Pack</th><th className="label">Trained</th><th /></tr></thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.version}>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {v.version}
                    {project.latest_version === v.version && <span className="label" style={{ color: "var(--violet)", marginLeft: 8 }}>latest</span>}
                  </td>
                  <td>
                    <span className="chip"><i className="dot" style={{ background: v.status === "published" ? "var(--violet)" : v.status === "yanked" ? "var(--safranin)" : "var(--line)" }} />{v.status}</span>
                    <p className="faint" style={{ margin: "4px 0 0", fontSize: 12 }}>{STATUS_TEXT[v.status]}</p>
                  </td>
                  <td className="mono faint">{v.eval ? `${v.eval.passed}/${v.eval.cases}` : "–"}</td>
                  <td className="mono faint">{kb(v.size_bytes)}</td>
                  <td className="faint" style={{ fontSize: 13 }}>{ago(v.trained_at)}</td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      {v.status !== "published" && v.status !== "yanked" && (
                        <button className="btn small" disabled={!!busy} onClick={() => setStatus(v, "published")}>{busy === v.version ? "…" : "Publish"}</button>
                      )}
                      {v.status === "published" && <button className="btn ghost small" disabled={!!busy} onClick={() => setStatus(v, "deprecated")}>Deprecate</button>}
                      {v.status !== "yanked" && <button className="btn danger small" disabled={!!busy} onClick={() => setStatus(v, "yanked")}>Yank</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="panel panel-pad stack">
        <div className="spread">
          <h2 className="display">Use it in your agent</h2>
          <Link className="btn ghost small" href="/lab/keys">Create an API key</Link>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Give your agent the persona's knowledge as a tool, called once per sub-question. Your agent keeps its own model; the persona
          supplies the discipline.
        </p>
        <Snippet title="Go" code={`client := openpersona.NewClient(os.Getenv("OPENPERSONA_API_KEY"), openpersona.ClientOptions{
	BaseURL:   "${API}",
	StreamURL: "${STREAM}",
})
${goIdent(project.id)} := client.Persona("${project.id}")
tool, _ := openpersona.NewKnowledgeTool(ctx, ${goIdent(project.id)}, openpersona.ToolOptions{})
// pass tool.OpenAI() or tool.Anthropic() to your model; on a call: tool.Call(ctx, args)`} />
        <Snippet title="HTTP" code={`curl ${API}/v1/personas/${project.id}/knowledge \\
  -H "Authorization: Bearer $OPENPERSONA_API_KEY" \\
  -d '{"query": "…", "units": 8}'`} />
        <Snippet title="MCP" code={`URL:    ${API}/mcp
Header: Authorization: Bearer <your key>`} />
      </section>
    </div>
  );
}

const goIdent = (id: string) => id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()).replace(/^[0-9]/, "p$&");

function Snippet({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="spread" style={{ marginBottom: 6 }}>
        <span className="label">{title}</span>
        <button className="btn ghost small" onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="mono" style={{ margin: 0, padding: 14, background: "var(--ink)", color: "#e6ecef", borderRadius: 8, overflowX: "auto", fontSize: 12.5 }}>{code}</pre>
    </div>
  );
}
