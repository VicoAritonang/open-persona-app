import Link from "next/link";
import { ago, kb, type Project } from "@/lib/api";

export type SpecimenState = "growing" | "published" | "failed" | "draft";

export function stateOf(p: Project): SpecimenState {
  const t = p.last_training;
  if (t && (t.status === "queued" || t.status === "running")) return "growing";
  if (p.latest_version) return "published";
  if (t?.status === "failed") return "failed";
  return "draft";
}

const stateLabel: Record<SpecimenState, string> = {
  growing: "Training",
  published: "Published",
  failed: "Last run failed",
  draft: "Not published",
};

// A project as the label on a specimen jar: id, version, what is inside.
export function Specimen({ p }: { p: Project }) {
  const state = stateOf(p);
  const t = p.last_training;
  return (
    <Link href={`/lab/${p.id}`} className="specimen" data-state={state}>
      <div className="spread">
        <span className="label">{p.id}{p.latest_version ? `@${p.latest_version}` : ""}</span>
        <span className="label" style={{ color: state === "growing" ? "#8a6210" : state === "published" ? "var(--violet)" : state === "failed" ? "var(--safranin)" : undefined }}>
          {stateLabel[state]}
        </span>
      </div>
      <div>
        <h3 className="display">{p.spec.name}</h3>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: 14 }}>{p.spec.role}</p>
      </div>
      <div className="perf row mono faint" style={{ gap: 14, fontSize: 12 }}>
        <span>{p.sources} source{p.sources === 1 ? "" : "s"} · {kb(p.source_bytes)}</span>
        <span>{p.versions} version{p.versions === 1 ? "" : "s"}</span>
        {state === "growing" && t ? (
          <span>{t.chunks_total ? `${t.chunks_done}/${t.chunks_total} chunks` : "starting"}</span>
        ) : (
          <span>{ago(p.updated_at)}</span>
        )}
      </div>
    </Link>
  );
}
