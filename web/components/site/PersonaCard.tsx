import Link from "next/link";
import type { HubPersona } from "@/lib/site";

const AVATAR: Record<string, string> = {
  "indonesian-law": "var(--acc)",
  kora: "var(--k-procedure)",
  fina: "var(--k-concept)",
};

export function PersonaCard({ p, featured = false }: { p: HubPersona; featured?: boolean }) {
  return (
    <Link href={`/hub/${p.id}`} className={`pcard${featured ? " featured" : ""}`}>
      <div className="pcard-top">
        <span className="avatar" style={{ background: AVATAR[p.id] ?? "var(--fg-2)" }}>{p.name[0]}</span>
        <div style={{ minWidth: 0 }}>
          <span className="owner">{p.owner} /</span>
          <h3 className="h3">{p.name}</h3>
        </div>
        <span className={`tag${p.kind === "pack" ? " k" : ""}`} style={{ marginLeft: "auto" }}>
          {p.kind === "pack" ? `pack v${p.version}` : "recipe"}
        </span>
      </div>
      <p>{p.tagline}</p>
      <div className="tags">
        <span className="tag">{p.domain}</span>
        <span className="tag">{p.language}</span>
        {p.tags.slice(0, 2).map((t) => <span key={t} className="tag">{t}</span>)}
      </div>
      <div className="pcard-stats">
        {p.stats.map((s) => (
          <span key={s.label}><b className="tnum">{s.value}</b>{s.label}</span>
        ))}
        <span style={{ marginLeft: "auto" }}>updated {p.updated}</span>
      </div>
    </Link>
  );
}
