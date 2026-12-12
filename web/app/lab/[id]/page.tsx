"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { stateOf } from "@/components/Specimen";
import { Brief } from "@/components/project/Brief";
import { Sources } from "@/components/project/Sources";
import { Train } from "@/components/project/Train";
import { Inspect } from "@/components/project/Inspect";
import { Assay } from "@/components/project/Assay";
import { Playground } from "@/components/project/Playground";
import { Publish } from "@/components/project/Publish";
import type { Project, Version } from "@/lib/api";
import { useAPI } from "@/lib/hooks";

// The stations of the bench, in working order.
const STATIONS = [
  { id: "brief", label: "Brief" },
  { id: "sources", label: "Sources" },
  { id: "train", label: "Train" },
  { id: "inspect", label: "Inspect" },
  { id: "assay", label: "Assay" },
  { id: "playground", label: "Playground" },
  { id: "publish", label: "Publish" },
] as const;
type Station = (typeof STATIONS)[number]["id"];
const NEEDS_VERSION: Station[] = ["inspect", "assay", "playground"];

export default function Page() {
  return (
    <Suspense>
      <ProjectPage />
    </Suspense>
  );
}

function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const station = (STATIONS.find((s) => s.id === search.get("at"))?.id ?? "brief") as Station;
  const { data: project, error, refresh, setData } = useAPI<Project>(`projects/${id}`);
  const growing = project ? stateOf(project) === "growing" : false;
  const versions = useAPI<{ versions: Version[]; latest: string }>(`projects/${id}/versions`);
  const [version, setVersion] = useState<string>();

  // Keep the project fresh while it trains; reload versions when a run ends.
  useEffect(() => {
    if (!growing) return;
    const t = setInterval(refresh, 4000);
    return () => { clearInterval(t); versions.refresh(); };
  }, [growing]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = versions.data?.versions ?? [];
  useEffect(() => {
    if (!list.length) return;
    if (!version || !list.some((v) => v.version === version)) setVersion(list[0].version);
  }, [list, version]);

  const go = (s: Station) => router.replace(`/lab/${id}?at=${s}`, { scroll: false });

  if (error && !project) return <p className="notice error">{error}</p>;
  if (!project) return <p className="label">Loading the specimen…</p>;

  return (
    <div>
      <div className="spread" style={{ marginBottom: 20, alignItems: "flex-end" }}>
        <div>
          <p className="label"><Link href="/lab" style={{ textDecoration: "none" }}>Personas</Link> / {project.id}</p>
          <h1 className="display" style={{ fontSize: 40 }}>{project.spec.name}</h1>
          <p className="muted" style={{ margin: "6px 0 0" }}>{project.spec.role}</p>
        </div>
        {NEEDS_VERSION.includes(station) && list.length > 0 && (
          <label className="field" style={{ minWidth: 220 }}>
            <span className="label">Version on the stage</span>
            <select className="select mono" value={version} onChange={(e) => setVersion(e.target.value)}>
              {list.map((v) => (
                <option key={v.version} value={v.version}>{v.version} · {v.status}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="stations" role="tablist">
        {STATIONS.map((s, i) => (
          <button key={s.id} role="tab" aria-selected={station === s.id} onClick={() => go(s.id)}>
            <span className="n">{i + 1}</span>{s.label}
            {s.id === "train" && growing && <span className="dot" style={{ background: "var(--agar)", marginLeft: 8 }} />}
          </button>
        ))}
      </div>

      {station === "brief" && <Brief project={project} onSaved={setData} />}
      {station === "sources" && <Sources project={project} onChange={refresh} onNext={() => go("train")} />}
      {station === "train" && <Train project={project} onChange={() => { refresh(); versions.refresh(); }} onInspect={() => go("inspect")} />}
      {NEEDS_VERSION.includes(station) && !list.length && (
        <div className="empty stack" style={{ justifyItems: "center" }}>
          <h2 className="display">Nothing on the stage yet</h2>
          <p className="muted" style={{ margin: 0 }}>Train the persona once; every run makes a version you can inspect here.</p>
          <button className="btn" onClick={() => go("train")}>Go to training</button>
        </div>
      )}
      {station === "inspect" && version && <Inspect project={project} version={version} />}
      {station === "assay" && version && <Assay project={project} version={version} onSaved={setData} />}
      {station === "playground" && version && <Playground project={project} version={version} />}
      {station === "publish" && <Publish project={project} versions={list} onChange={() => { versions.refresh(); refresh(); }} />}
    </div>
  );
}
