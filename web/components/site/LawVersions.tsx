"use client";

import { useEffect, useMemo, useState } from "react";
import { LAW_RELEASES, LINKS, type LawRelease } from "@/lib/site";

// One row of /hub/indonesian-law/sources.json, generated from law/sources.
type Source = {
  id: string;
  domain: string;
  domainName: string;
  kind: "statute" | "code" | "guide" | "cases";
  state: "in-force" | "amended" | "repealed" | "guide" | "cases";
  title: string;
  cite: string | null;
  no: string | null;
  year: number | null;
  status: string | null;
  source: string;
  url: string | null;
  updated: string;
  fetched: string | null;
};

const STATES: { id: Source["state"] | "all"; label: string; color: string }[] = [
  { id: "all", label: "Everything", color: "var(--fg-2)" },
  { id: "in-force", label: "In force", color: "var(--good)" },
  { id: "amended", label: "In force, amended", color: "var(--k-procedure)" },
  { id: "repealed", label: "Repealed, kept for transitions", color: "var(--bad)" },
  { id: "guide", label: "Expert guides", color: "var(--k-principle)" },
  { id: "cases", label: "Case studies", color: "var(--k-example)" },
];
const stateOf = (s: Source["state"]) => STATES.find((x) => x.id === s)!;
// The law first; the guides and case studies written around it after.
const KIND_ORDER: Record<Source["kind"], number> = { statute: 0, code: 0, guide: 1, cases: 2 };

const day = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function LawVersions() {
  const [version, setVersion] = useState(LAW_RELEASES[0].version);
  const release = LAW_RELEASES.find((r) => r.version === version)!;
  const [sources, setSources] = useState<Source[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setSources(null);
    fetch(release.manifest)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: Source[]) => live && setSources(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [release.manifest]);

  return (
    <div className="prose" style={{ display: "grid", gap: 8 }}>
      <div className="vhead">
        <h2 style={{ margin: 0 }}>Versions</h2>
        <div className="filters" role="group" aria-label="Version">
          {LAW_RELEASES.map((r, i) => (
            <button key={r.version} aria-pressed={r.version === version} onClick={() => setVersion(r.version)}>
              v{r.version}{i === 0 ? " · latest" : ""}
            </button>
          ))}
        </div>
      </div>
      <p>
        Every release is a frozen pack. The law it knows is the law that was fetched for it; nothing changes under you
        between releases. When a statute is passed or amended, the texts are fetched again and the pack is retrained,
        and only the chunks whose text changed are extracted again, so updates are cheap and arrive as a new version.
      </p>

      <ReleaseCard r={release} sources={sources} />

      <h2>What v{release.version} knows</h2>
      {failed ? (
        <p className="faint2">The source list could not be loaded. It is also in the files: <a href={release.manifest}>sources.json</a>.</p>
      ) : sources ? (
        <SourceTable sources={sources} />
      ) : (
        <p className="faint2">Loading the source list…</p>
      )}

      <h2>Not in v{release.version}</h2>
      <ul>
        {release.missing.map((m) => <li key={m}>{m}</li>)}
      </ul>

      <h2>Follow the updates</h2>
      <p>
        Releases are tagged <code>indonesian-law-v&lt;version&gt;</code> on GitHub. Watch the repository&apos;s releases to
        hear when a new one is out, or open an issue to ask for a statute.
      </p>
      <div className="hero-cta" style={{ marginTop: 0 }}>
        <a className="sbtn" href={`${LINKS.github}/releases`} target="_blank" rel="noreferrer">All releases <span className="arrow">→</span></a>
        <a className="sbtn" href={`${LINKS.issues}/new?title=${encodeURIComponent("Indonesian Law: add ")}`} target="_blank" rel="noreferrer">Request a statute</a>
      </div>
    </div>
  );
}

function ReleaseCard({ r, sources }: { r: LawRelease; sources: Source[] | null }) {
  const count = (f: (s: Source) => boolean) => (sources ? sources.filter(f).length : null);
  const statutes = count((s) => s.kind === "statute" || s.kind === "code");
  const inForce = count((s) => (s.kind === "statute" || s.kind === "code") && s.state !== "repealed");
  const newest = sources
    ?.filter((s) => s.kind === "statute" && s.year)
    .sort((a, b) => b.year! - a.year! || Number(b.no) - Number(a.no))[0];

  return (
    <div className="card release">
      <div className="release-top">
        <div>
          <span className="release-v">v{r.version}</span>
          <span className="tag k" style={{ marginLeft: 12, verticalAlign: "middle" }}>latest</span>
        </div>
        <a className="sbtn acc small" href={r.pack} target="_blank" rel="noreferrer" download>Download · {r.size}</a>
      </div>
      <div className="release-facts">
        <div><span>Law texts fetched</span><b>{day(r.fetched)}</b><i>JDIH BPK, Wikisource</i></div>
        <div><span>Treats as in force</span><b>{r.lawAsOf}</b><i>KUHP 2023 · KUHAP 2025</i></div>
        <div><span>Newest statute</span><b>{newest ? `UU ${newest.no}/${newest.year}` : "…"}</b><i>{newest ? shortTitle(newest.title) : ""}</i></div>
        <div><span>Pack frozen</span><b>{day(r.frozen)}</b><i>{r.units.toLocaleString("en-US")} units</i></div>
      </div>
      <div className="release-counts">
        <span><b className="tnum">{statutes ?? "…"}</b> laws and codes</span>
        <span><b className="tnum">{inForce ?? "…"}</b> in force</span>
        <span><b className="tnum">{count((s) => s.state === "repealed") ?? "…"}</b> repealed, for transitions</span>
        <span><b className="tnum">{count((s) => s.kind === "guide") ?? "…"}</b> expert guides</span>
        {!!count((s) => s.kind === "cases") && <span><b className="tnum">{count((s) => s.kind === "cases")}</b> case-study files</span>}
      </div>
      <ul className="release-notes">
        {r.notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </div>
  );
}

function shortTitle(t: string) {
  return t.replace(/^UU No\. \d+ Tahun \d+ tentang /, "").replace(/^Perubahan /, "Amending ");
}

function SourceTable({ sources }: { sources: Source[] }) {
  const domains = useMemo(() => {
    const seen = new Map<string, string>();
    sources.forEach((s) => seen.set(s.domain, s.domainName));
    return [["all", "All areas"], ...Array.from(seen)] as [string, string][];
  }, [sources]);
  const [q, setQ] = useState("");
  const [domain, setDomain] = useState("all");
  const [state, setState] = useState<(typeof STATES)[number]["id"]>("all");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sources
      .filter((s) => (domain === "all" || s.domain === domain) && (state === "all" || s.state === state))
      .filter((s) => !needle || [s.title, s.cite ?? "", s.status ?? "", s.no && s.year ? `${s.no}/${s.year}` : ""].join(" ").toLowerCase().includes(needle))
      .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.domain.localeCompare(b.domain) || (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title));
  }, [sources, q, domain, state]);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <input className="search" placeholder="Search a law: KUHP, 1/2023, perkawinan, ketenagakerjaan…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the laws in this version" />
      <div className="filters" role="group" aria-label="Area of law">
        {domains.map(([id, name]) => (
          <button key={id} aria-pressed={domain === id} onClick={() => setDomain(id)}>{name}</button>
        ))}
      </div>
      <div className="filters" role="group" aria-label="Status">
        {STATES.filter((s) => s.id === "all" || sources.some((x) => x.state === s.id)).map((s) => (
          <button key={s.id} aria-pressed={state === s.id} onClick={() => setState(s.id)}>
            {s.id !== "all" && <span className="dot" style={{ background: s.color }} />}{s.label}
          </button>
        ))}
      </div>
      <p className="faint2" style={{ margin: 0, fontSize: 14 }}>
        {rows.length} of {sources.length} sources
      </p>
      <div className="srcs" role="table" aria-label="Sources in this version">
        <div className="srow shead" role="row">
          <span role="columnheader">Source</span>
          <span role="columnheader">Status</span>
          <span role="columnheader">Text from</span>
          <span role="columnheader">Fetched</span>
        </div>
        {rows.map((s) => {
          const st = stateOf(s.state);
          return (
            <div key={s.id} className="srow" role="row">
              <span role="cell" className="stitle">
                <b>{s.title}</b>
                <i>{s.domainName}{s.status ? ` · ${s.status}` : ""}</i>
              </span>
              <span role="cell"><span className="sstate" style={{ color: st.color, borderColor: st.color }}>{st.label.replace(", kept for transitions", "")}</span></span>
              <span role="cell" className="ssrc">
                {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.source} ↗</a> : s.kind === "cases" ? "Klinik Hukumonline" : s.kind === "guide" ? "Written for this pack" : s.source}
              </span>
              <span role="cell" className="sdate tnum">
                {s.fetched ? day(s.fetched) : `revised ${day(s.updated)}`}
              </span>
            </div>
          );
        })}
        {!rows.length && <div className="srow"><span className="faint2">Nothing matches.</span></div>}
      </div>
    </div>
  );
}
