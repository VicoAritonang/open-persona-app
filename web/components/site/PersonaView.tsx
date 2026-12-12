"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KINDS, INDONESIAN_LAW, LAW_RELEASES, type HubPersona } from "@/lib/site";
import { snippets } from "@/lib/snippets";
import { CostCalculator, GetStarted, LabClimb, ThreeWays } from "./AgentPitch";
import { BenchExplorer } from "./BenchExplorer";
import { CloudButton } from "./CloudGate";
import { CodeTabs } from "./bits";
import { LawVersions } from "./LawVersions";

export type SpecBits = { role: string; description: string; tone: string; expertise: string[]; boundaries: string[]; rules: number; units: number; sources: number };

const TABS = [
  { id: "card", label: "Persona card" },
  { id: "benchmark", label: "Benchmark" },
  { id: "versions", label: "Versions & laws" },
  { id: "files", label: "Files" },
  { id: "use", label: "Use it" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function PersonaView({ p, spec }: { p: HubPersona; spec?: SpecBits }) {
  const trained = p.kind === "pack";
  const tabs = TABS.filter((t) => trained || (t.id !== "benchmark" && t.id !== "versions"));
  const [tab, setTab] = useState<Tab>("card");

  // Deep links: /hub/indonesian-law#benchmark
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as Tab;
      if (tabs.some((t) => t.id === h)) setTab(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  };

  const pack = p.files[0];
  const handover = p.files.find((f) => f.name === "HANDOVER.md");

  return (
    <main>
      <section className="ph">
        <div className="wrap" style={{ display: "grid", gap: 18 }}>
          <div className="crumbs">
            <Link href="/hub">hub</Link><span>/</span><span>{p.owner}</span><span>/</span><b style={{ color: "var(--fg)" }}>{p.id}</b>
          </div>
          <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
            <h1 className="h2">{p.name}</h1>
            <span className={`tag${trained ? " k" : ""}`}>{trained ? `pack v${p.version}` : "recipe"}</span>
          </div>
          <p className="lede">{p.tagline}</p>
          <div className="tags">
            <span className="tag">{p.domain}</span>
            <span className="tag">{p.language}</span>
            {p.tags.map((t) => <span key={t} className="tag">{t}</span>)}
          </div>
          <div className="ptabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => choose(t.id)}>{t.label}</button>
            ))}
          </div>
        </div>
      </section>

      <div className="wrap playout">
        <div style={{ minWidth: 0 }}>
          {tab === "card" && (p.id === "indonesian-law" && spec ? <LawCard spec={spec} /> : <RecipeCard p={p} />)}
          {tab === "benchmark" && <LawBenchmark />}
          {tab === "versions" && <LawVersions />}
          {tab === "files" && <Files p={p} />}
          {tab === "use" && <Use p={p} />}
        </div>

        <aside className="side">
          <div className="card" style={{ display: "grid", gap: 10 }}>
            {trained ? (
              <>
                <a className="sbtn acc" href={pack.href} target="_blank" rel="noreferrer" download>Download {pack.name} <span className="faint2" style={{ color: "inherit", opacity: 0.6 }}>{pack.size}</span></a>
                {handover && <a className="sbtn" href={handover.href} download>Download handover</a>}
                <CloudButton href="/lab" what={`${p.name} on OpenPersona Cloud`} className="sbtn">Try it in the cloud</CloudButton>
              </>
            ) : (
              <>
                <a className="sbtn acc" href={p.source} target="_blank" rel="noreferrer">Get the recipe</a>
                <CloudButton href="/lab" what={`Training ${p.name} in the lab`} className="sbtn">Train it in the lab</CloudButton>
              </>
            )}
          </div>
          {p.id === "indonesian-law" && (
            <div className="card" style={{ display: "grid", gap: 14 }}>
              <p className="eyebrow" style={{ color: "var(--fg-3)" }}>What the pack holds</p>
              <dl className="kv">
                <dt>Sources</dt><dd className="tnum">{INDONESIAN_LAW.report.sources}</dd>
                <dt>Chunks</dt><dd className="tnum">{INDONESIAN_LAW.report.chunks.toLocaleString("en-US")}</dd>
                <dt>Units</dt><dd className="tnum">{INDONESIAN_LAW.report.units.toLocaleString("en-US")}</dd>
                <dt>Entities</dt><dd className="tnum">{INDONESIAN_LAW.report.entities.toLocaleString("en-US")}</dd>
                <dt>Built-in eval</dt><dd className="tnum">{INDONESIAN_LAW.eval.passed} / {INDONESIAN_LAW.eval.cases}</dd>
                <dt>Retrieval</dt><dd>24 units + 4 excerpts</dd>
              </dl>
              <KindBar />
            </div>
          )}
          <div className="card">
            <dl className="kv">
              <dt>Owner</dt><dd>{p.owner}</dd>
              <dt>Updated</dt><dd>{p.updated}</dd>
              {p.id === "indonesian-law" && (
                <>
                  <dt>Law fetched</dt><dd>{LAW_RELEASES[0].fetched}</dd>
                  <dt>In force as of</dt><dd>{LAW_RELEASES[0].lawAsOf}</dd>
                </>
              )}
              <dt>License</dt><dd>{p.license}</dd>
              <dt>Runs with</dt><dd>{trained ? "library @main" : "library v0.1+"}</dd>
            </dl>
          </div>
        </aside>
      </div>
    </main>
  );
}

function KindBar() {
  const total = Object.values(INDONESIAN_LAW.byKind).reduce((a, b) => a + b, 0);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="kindbar" aria-hidden>
        {KINDS.map((k) => <i key={k.kind} style={{ width: `${(INDONESIAN_LAW.byKind[k.kind] / total) * 100}%`, background: k.color }} />)}
      </div>
      <div className="legend">
        {KINDS.map((k) => (
          <div key={k.kind}><span className="sw" style={{ background: k.color }} /><span>{k.label}</span><span>{INDONESIAN_LAW.byKind[k.kind].toLocaleString("en-US")}</span></div>
        ))}
      </div>
    </div>
  );
}

function LawCard({ spec }: { spec: SpecBits }) {
  return (
    <article className="prose">
      <div className="pitch">
        <p className="eyebrow">For agent builders</p>
        <h2 style={{ marginTop: 0 }}>Build your legal agent on a small model. The pack carries the law.</h2>
        <p>
          Most agents carry their expertise in a system prompt and a vector store of raw chunks. This pack is the
          alternative: Indonesian law compiled once into 46,151 cited units, tuned in the lab against held-out cases, and
          frozen into one file you drop next to your agent. gpt-4o-mini with this pack scores 81% on cases it never saw,
          for $0.0022 a question.
        </p>
      </div>
      <ThreeWays />
      <div style={{ height: 16 }} />
      <CostCalculator />
      <div style={{ height: 16 }} />
      <LabClimb />
      <div style={{ height: 16 }} />
      <GetStarted />
      <p style={{ marginTop: 16 }}>
        Which laws are inside, and when they were fetched: <a href="#versions">Versions &amp; laws</a>.
      </p>

      <h2>What this persona is</h2>
      <p>
        <b>{spec.role}.</b> It answers questions about Indonesian positive law and analyses cases, citing the article,
        paragraph and statute for every rule (for example <i>Pasal 492 UU 1/2023 tentang KUHP</i>), separating the law in
        force from repealed law, then applying it to the facts: elements, procedure, deadlines, evidence, risk and next
        steps. Its tone: <i>{spec.tone}</i>.
      </p>
      <p>
        The law changed under everyone&apos;s feet: the new criminal code (KUHP 2023) and criminal procedure code (KUHAP 2025)
        took effect on 2 January 2026, and parts of the ITE law expired with them. The pack was trained on the texts as
        they stand, and its retrieval ranks units that only cite repealed provisions down unless the question is about
        the old law.
      </p>

      <h2>What it knows</h2>
      <ul>
        {spec.expertise.map((e) => <li key={e}>{e}</li>)}
      </ul>

      <h2>What it will not do</h2>
      <ul>
        {spec.boundaries.map((b) => <li key={b}>{b}</li>)}
      </ul>

      <h2>How it was trained</h2>
      <table>
        <tbody>
          <tr><td>Corpus</td><td>178 sources, about 18 million characters: 158 statutes from JDIH BPK (including KUHP 2023, KUHAP 2025 and UU 1/2026), the 1945 Constitution, KUHPerdata, KUHD, the Compilation of Islamic Law, the repealed KUHP (for transitional cases), 14 expert guides written for this pack and checked against the official texts, and a 57-entry bridge from everyday words to the right article. No third-party commentary or Q&amp;A</td></tr>
          <tr><td>Extraction</td><td>Claude Haiku 5.5, through the library&apos;s handoff backend: the trainer writes batches, Claude Code sessions return units, the trainer validates every reply before it enters the cache</td></tr>
          <tr><td>Embeddings</td><td>OpenAI text-embedding-3-small over each unit's title, body and tags; about 10 million tokens, under $0.30</td></tr>
          <tr><td>Ranking</td><td>{spec.rules} rank rules in the spec: repealed law ×0.4, status of a repealed article ×2.5, 57 topic → statute boosts ×1.5, a 5× candidate pool, duplicates dropped</td></tr>
          <tr><td>Build</td><td>assembled in about 20 seconds (46 minutes before an index fix found while building this pack, now in the library)</td></tr>
        </tbody>
      </table>

      <h2>Limits worth knowing</h2>
      <ul>
        <li>It is a research tool, not a lawyer. Statute texts come from OCR of JDIH PDFs; the State Gazette remains the authentic text.</li>
        <li>The answering model sometimes still cites an old article from its own memory even when the replacement is in its context.</li>
        <li>In multi-party cases, the second offence is the one most often missed. Ask one question per party and per act.</li>
        <li>Two statutes were left out for size: UU 4/2023 (financial sector) and UU 4/2026.</li>
      </ul>
    </article>
  );
}

function RecipeCard({ p }: { p: HubPersona }) {
  return (
    <article className="prose">
      <h2>A recipe, not a pack</h2>
      <p>
        {p.name} ships as its spec and sources in the library&apos;s <code>examples/</code>. Train it yourself in a few
        minutes with any OpenAI-compatible extraction model; the pack you get is yours to run, change and share.
      </p>
      <p>{p.tagline}</p>
      <h2>Train it</h2>
      <CodeTabs
        tabs={[
          {
            id: "train",
            label: "openpersona train",
            lang: "sh",
            code: `git clone https://github.com/VicoAritonang/open-persona && cd open-persona
go install ./cmd/openpersona

openpersona train -spec examples/${p.id === "kora" ? "travel" : "finance"}/spec.json \\
                  -src  examples/${p.id === "kora" ? "travel" : "finance"}/sources \\
                  -eval examples/${p.id === "kora" ? "travel" : "finance"}/eval.json \\
                  -out  packs/${p.id}.persona`,
          },
        ]}
      />
    </article>
  );
}

function Files({ p }: { p: HubPersona }) {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="files">
        {p.files.map((f) => (
          <div key={f.name} className="file-row">
            <span className="ficon" aria-hidden style={{ color: "var(--fg-3)" }}>{f.name.endsWith("/") ? "▤" : "▢"}</span>
            <div style={{ minWidth: 0 }}>
              <div className="fname">{f.name}</div>
              <div className="fwhat">{f.what}</div>
            </div>
            <span className="fsize">{f.size}</span>
            <a className="sbtn small" href={f.href} {...(f.external ? { target: "_blank", rel: "noreferrer" } : { download: true })}>
              {f.external ? "Open" : "Download"}
            </a>
          </div>
        ))}
      </div>
      {p.kind === "pack" && (
        <p className="faint2" style={{ margin: 0, fontSize: 14 }}>
          The pack is a release asset on GitHub (it is too big for this site). Its embeddings are
          text-embedding-3-small: set <code>OPENAI_API_KEY</code> for semantic retrieval, or open it with
          <code>NoEmbeddings</code> for lexical and graph retrieval only.
        </p>
      )}
    </div>
  );
}

function Use({ p }: { p: HubPersona }) {
  const q = p.id === "indonesian-law" ? "penipuan jual beli online" : p.id === "kora" ? "kereta Nagoya ke Kariya" : "pembelian server 40 juta";
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <CodeTabs tabs={snippets(p.id, q)} />
      <div className="card" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 300px" }}>
          <h3 className="h3" style={{ marginBottom: 6 }}>Or call it on OpenPersona Cloud</h3>
          <p className="soft" style={{ margin: 0, fontSize: 15 }}>An API key scoped to this persona, the same endpoints, streaming chat and usage. No pack to host.</p>
        </div>
        <CloudButton href="/lab/keys" what="API keys on OpenPersona Cloud" className="sbtn acc">Get an API key</CloudButton>
      </div>
    </div>
  );
}

function LawBenchmark() {
  return (
    <div className="prose" style={{ display: "grid", gap: 8 }}>
      <h2>Held-out cases: graph vs RAG vs a frontier model</h2>
      <p>
        40 multi-step legal cases written after tuning ended and checked against the statute texts, answered by an agent
        that may call the knowledge tool as often as it likes. Each answer graded 0–2.
      </p>
      <div className="card" style={{ padding: 22 }}>
        <div className="bars">
          <Bar label="gpt-4o-mini + Indonesian Law pack" v={81} note="65/80" color="var(--acc)" />
          <Bar label="gpt-4o-mini + raw-chunk RAG" v={64} note="51/80" color="var(--fg-3)" />
        </div>
      </div>
      <table>
        <thead><tr><th>8-case sample</th><th>Score</th><th>Cost / question</th></tr></thead>
        <tbody>
          <tr><td><b>gpt-4o-mini + graph</b></td><td className="n">14/16</td><td className="n">$0.0022</td></tr>
          <tr><td>gpt-5, no graph</td><td className="n">13/16</td><td className="n">$0.0570</td></tr>
          <tr><td>gpt-4o-mini + raw-chunk RAG</td><td className="n">10/16</td><td className="n">$0.0019</td></tr>
        </tbody>
      </table>
      <p>
        gpt-5 was careful: it declined to name KUHP 2023 article numbers it was unsure of, but got the limitation period
        badly wrong (30 years; it is 5, Pasal 1971 KUHPerdata). Raw RAG often served repealed articles as the law in force
        (Pasal 378, &quot;340 UU 1/2023&quot;).
      </p>

      <h2>Read every answer</h2>
      <BenchExplorer />

      <h2>How it got there</h2>
      <table>
        <thead><tr><th>Run</th><th>Set</th><th>Change</th><th>Score</th></tr></thead>
        <tbody>
          <tr><td>agentik-0</td><td>tuning (40)</td><td>baseline</td><td className="n">50%</td></tr>
          <tr><td>agentik-2</td><td>tuning (40)</td><td>boilerplate removed, lay-term bridge, legal rerank, tool required on step one</td><td className="n">72%</td></tr>
          <tr><td>holdout-0</td><td>held-out (40)</td><td>first look at unseen cases</td><td className="n">75%</td></tr>
          <tr><td>bench-1 A</td><td>held-out (40)</td><td>rank rules moved into the library, a date tool</td><td className="n">79%</td></tr>
          <tr><td>bench-2 A</td><td>held-out (40)</td><td>re-embedded with tags, duplicates merged</td><td className="n">78%</td></tr>
          <tr><td>bench-3 A</td><td>held-out (40)</td><td>this release: third-party case studies removed</td><td className="n">81%</td></tr>
        </tbody>
      </table>

      <h2>Retrieval and unit quality</h2>
      <table>
        <thead><tr><th>Check</th><th>Result</th></tr></thead>
        <tbody>
          <tr><td>66 retrieval questions, all expected facts in context (units + source excerpts); graph units alone: hit@1 / hit@5</td><td className="n">66/66 · 61% · 94%</td></tr>
          <tr><td>Same questions, no embeddings: graph vs raw chunks</td><td className="n">93.7% vs 85.3% of facts in context</td></tr>
          <tr><td>Regulation units that cite an article</td><td className="n">92.4%</td></tr>
          <tr><td>Citations grounded in the source chunk</td><td className="n">92.8%</td></tr>
          <tr><td>Numbers in a unit found in its source</td><td className="n">91.8%</td></tr>
          <tr><td>Articles in a chunk cited by at least one unit</td><td className="n">95.7%</td></tr>
          <tr><td>Citation accuracy, automatic lower bound (manual sample: about 98%)</td><td className="n">89.3%</td></tr>
        </tbody>
      </table>

      <h2>Read these numbers honestly</h2>
      <div className="callout">
        <ul style={{ margin: 0 }}>
          <li><b>Read it as about 80%.</b> Three builds of the same statute units scored 79%, 78% and 81%, one run each; the differences are within run-to-run noise. This release is the 81% one, built without the third-party case studies.</li>
          <li><b>The RAG and gpt-5 arms ran once, in December</b>, against the same cases; neither depends on the pack&apos;s embeddings.</li>
          <li><b>The held-out set is partly seen.</b> Some rank-rule topics were written after the held-out cases existed, so the score is likely a little optimistic. A fresh held-out set #2 is planned.</li>
          <li><b>gpt-5 ran on 8 cases only</b> (budget). Matching it there is a sample, not statistical proof.</li>
          <li><b>One grader</b> (Claude), not yet calibrated against a human; a 0–2 scale is coarse; one run per configuration.</li>
          <li><b>Keys can be wrong too:</b> three were corrected when the ITE-law sunset was found, and re-graded.</li>
        </ul>
      </div>
    </div>
  );
}

function Bar({ label, v, note, color }: { label: string; v: number; note: string; color: string }) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setW(v));
    return () => cancelAnimationFrame(id);
  }, [v]);
  return (
    <div className="barrow">
      <span style={{ color: "var(--fg)" }}>{label}</span>
      <span className="track"><i style={{ width: `${w}%`, background: color }} /></span>
      <span className="v">{v}% <span className="faint2" style={{ fontSize: 12 }}>{note}</span></span>
    </div>
  );
}
