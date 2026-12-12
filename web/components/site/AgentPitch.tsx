"use client";

import Link from "next/link";
import { useState } from "react";
import { AGENT_ARMS, LAB_RUNS, LAW_RELEASES, PACK_URL } from "@/lib/site";
import { CodeTabs } from "./bits";

// The case for building an agent on a compiled pack instead of a long system
// prompt or RAG over raw chunks, told with the Indonesian Law numbers.

export function ThreeWays() {
  return (
    <div className="ways">
      <div className="card way">
        <span className="way-n">01</span>
        <h3 className="h3">A long system prompt</h3>
        <p>The model answers from what it remembers. A big model remembers more and costs 26× more per question, and in our sample still put a limitation period at 30 years. It is 5.</p>
        <span className="way-foot">knowledge: the model&apos;s memory</span>
      </div>
      <div className="card way">
        <span className="way-n">02</span>
        <h3 className="h3">RAG over raw chunks</h3>
        <p>Paragraphs as they were written. Repealed and current articles compete on similarity, and the small model often cites the old one as the law in force.</p>
        <span className="way-foot">64% on held-out cases</span>
      </div>
      <div className="card way us">
        <span className="way-n">03</span>
        <h3 className="h3">A compiled knowledge pack</h3>
        <p>Typed, cited units, improved in the lab against evals until the answers held, then frozen. The small model gets the rule and its article, nothing else.</p>
        <span className="way-foot">81% with gpt-4o-mini</span>
      </div>
    </div>
  );
}

const STEPS = [1_000, 3_000, 10_000, 30_000, 100_000, 300_000, 1_000_000];

export function CostCalculator() {
  const [i, setI] = useState(3);
  const n = STEPS[i];
  const max = Math.max(...AGENT_ARMS.map((a) => a.perQ)) * n;
  const pack = AGENT_ARMS.find((a) => a.id === "pack")!.perQ * n;
  const big = AGENT_ARMS.find((a) => a.id === "big")!.perQ * n;
  const usd = (v: number) => (v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString("en-US")}`);

  return (
    <div className="card calc">
      <div className="calc-head">
        <div>
          <p className="eyebrow" style={{ color: "var(--fg-3)" }}>What your agent would pay</p>
          <p className="calc-n"><b className="tnum">{n.toLocaleString("en-US")}</b> legal questions a month</p>
        </div>
        <p className="calc-save">
          <span>saved against gpt-5</span>
          <b className="tnum">{usd(big - pack)}</b>
        </p>
      </div>
      <input
        type="range"
        min={0}
        max={STEPS.length - 1}
        step={1}
        value={i}
        onChange={(e) => setI(Number(e.target.value))}
        aria-label="Questions per month"
        aria-valuetext={`${n.toLocaleString("en-US")} questions a month`}
        className="calc-range"
      />
      <div className="bars" style={{ marginTop: 6 }}>
        {AGENT_ARMS.map((a) => {
          const cost = a.perQ * n;
          return (
            <div key={a.id} className="barrow">
              <span style={{ color: a.id === "pack" ? "var(--fg)" : "var(--fg-2)" }}>
                {a.label}
                <span className="faint2" style={{ display: "block", fontSize: 12 }}>{a.score}</span>
              </span>
              <span className="track"><i style={{ width: `${Math.max(0.6, (cost / max) * 100)}%`, background: a.color }} /></span>
              <span className="v tnum">{usd(cost)}</span>
            </div>
          );
        })}
      </div>
      <p className="faint2" style={{ margin: 0, fontSize: 13 }}>
        Measured cost per question on the held-out benchmark, every step of the tool loop included: $0.0022 with the
        pack, $0.057 for gpt-5. Query embeddings add about $0.000002.
      </p>
    </div>
  );
}

export function LabClimb() {
  return (
    <div className="card climb">
      <p className="eyebrow" style={{ color: "var(--fg-3)" }}>Improved in the lab, not in production</p>
      <div className="climb-bars" style={{ gridTemplateColumns: `repeat(${LAB_RUNS.length}, minmax(0, 1fr))` }}>
        {LAB_RUNS.map((r) => (
          <div key={r.run} className="climb-col">
            <span className="climb-track">
              <span className="tnum">{r.score}%</span>
              <i style={{ height: `${r.score * 1.4}px`, background: r.set === "held-out" ? "var(--acc)" : "var(--fg-3)" }} />
            </span>
            <b>{r.run}</b>
            <em>{r.what}</em>
          </div>
        ))}
      </div>
      <p className="faint2" style={{ margin: 0, fontSize: 13 }}>
        Same small model every run. What changed was the pack: its sources, its rank rules, the tools beside it. Grey: tuning
        cases; yellow: 40 cases written after tuning ended.
      </p>
    </div>
  );
}

const AGENT_GO = `// 1. Open the pack once, in your process.
law, err := local.Open("indonesian-law.persona", local.Options{})

// 2. Give your agent one tool: "indonesian-law_knowledge".
tool, err := openpersona.NewKnowledgeTool(ctx, law, openpersona.ToolOptions{})

// 3. Use the cheap model. The pack carries the expertise.
agent := yourframework.NewAgent("gpt-4o-mini", tool)`;

export function GetStarted() {
  const r = LAW_RELEASES[0];
  return (
    <div className="grid-2s" style={{ gap: 20, alignItems: "stretch" }}>
      <div className="card" style={{ display: "grid", gap: 16, alignContent: "start" }}>
        <h3 className="h3" style={{ margin: 0 }}>A legal agent in an afternoon</h3>
        <ol className="gs">
          <li><b>Download the pack.</b> One {r.size} file, the law as fetched on {new Date(r.fetched + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.</li>
          <li><b>Read HANDOVER.md</b>, or hand it to your coding agent: wiring, prompts, limits.</li>
          <li><b>Give your agent the knowledge tool</b> and let it call it once per sub-question.</li>
        </ol>
        <div className="hero-cta" style={{ marginTop: "auto" }}>
          <a className="sbtn acc" href={PACK_URL} target="_blank" rel="noreferrer" download>Download v{r.version} <span className="arrow">↓</span></a>
          <a className="sbtn" href="/hub/indonesian-law/HANDOVER.md" download>Handover</a>
        </div>
      </div>
      <CodeTabs tabs={[{ id: "agent", label: "agent.go", lang: "go", code: AGENT_GO }]} />
    </div>
  );
}

/** The whole pitch, for the landing page. */
export function AgentPitch() {
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <ThreeWays />
      <div className="grid-2s" style={{ gap: 20, alignItems: "stretch" }}>
        <CostCalculator />
        <LabClimb />
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link className="sbtn acc" href="/hub/indonesian-law">Get Indonesian Law <span className="arrow">→</span></Link>
        <Link className="sbtn" href="/hub/indonesian-law#benchmark">Read every benchmark answer</Link>
      </div>
    </div>
  );
}
