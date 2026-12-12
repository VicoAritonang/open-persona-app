"use client";

import { useMemo, useState } from "react";
import { HUB } from "@/lib/site";
import { PersonaCard } from "./PersonaCard";

const DOMAINS = ["All", ...Array.from(new Set(HUB.map((p) => p.domain)))];

export function HubBrowser() {
  const [q, setQ] = useState("");
  const [domain, setDomain] = useState("All");
  const [kind, setKind] = useState<"all" | "pack" | "recipe">("all");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return HUB.filter((p) =>
      (domain === "All" || p.domain === domain) &&
      (kind === "all" || p.kind === kind) &&
      (!needle || [p.name, p.tagline, p.domain, p.language, ...p.tags].join(" ").toLowerCase().includes(needle)),
    );
  }, [q, domain, kind]);

  return (
    <div style={{ display: "grid", gap: 24 }}>
      <div className="spread-s" style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <input className="search" placeholder="Search personas, domains, tags…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search personas" />
        <div className="filters" role="group" aria-label="Domain">
          {DOMAINS.map((d) => (
            <button key={d} aria-pressed={domain === d} onClick={() => setDomain(d)}>{d}</button>
          ))}
        </div>
        <div className="filters" role="group" aria-label="Type" style={{ marginLeft: "auto" }}>
          {(["all", "pack", "recipe"] as const).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === "all" ? "Everything" : k === "pack" ? "Trained packs" : "Recipes"}
            </button>
          ))}
        </div>
      </div>
      <p className="faint2" style={{ margin: 0, fontSize: 14 }}>
        {list.length} {list.length === 1 ? "persona" : "personas"} · a <b style={{ color: "var(--fg-2)" }}>pack</b> is trained and ready to download; a{" "}
        <b style={{ color: "var(--fg-2)" }}>recipe</b> is the spec and sources, to train yourself.
      </p>
      {list.length ? (
        <div className="grid-3">
          {list.map((p) => <PersonaCard key={p.id} p={p} featured={p.id === "indonesian-law"} />)}
        </div>
      ) : (
        <div className="card" style={{ textAlign: "center", padding: 48 }}>
          <p className="soft" style={{ margin: 0 }}>Nothing matches “{q}” yet. Grow it yourself and share it.</p>
        </div>
      )}
    </div>
  );
}
