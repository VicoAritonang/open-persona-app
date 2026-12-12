import Link from "next/link";
import { Hero } from "@/components/site/Hero";
import { Film } from "@/components/site/Film";
import { CodeTabs, CountUp, Reveal } from "@/components/site/bits";
import { CloudButton } from "@/components/site/CloudGate";
import { PersonaCard } from "@/components/site/PersonaCard";
import { AgentPitch } from "@/components/site/AgentPitch";
import { HUB, KINDS, LINKS, INDONESIAN_LAW } from "@/lib/site";
import { snippets } from "@/lib/snippets";

export default function Landing() {
  return (
    <main>
      <Hero />
      <Film />

      {/* What a unit is */}
      <section className="section">
        <div className="wrap">
          <Reveal className="section-head">
            <p className="eyebrow">Inside the graph</p>
            <h2 className="h2">Not chunks of text. Units of knowledge, each with its source.</h2>
            <p className="lede">
              Training reads every chunk once and writes what it teaches as typed units. Retrieval then picks units, not
              paragraphs, so the model gets the rule and its article instead of the page it happened to be on.
            </p>
          </Reveal>
          <div className="kinds">
            {KINDS.map((k, i) => (
              <Reveal key={k.kind} delay={i * 60} className="kind">
                <span className="sw" style={{ background: k.color, width: 14, height: 14, borderRadius: 4 }} />
                <b>{k.label}</b>
                <span>{k.blurb}</span>
                <span className="tnum" style={{ color: "var(--fg-2)" }}>{INDONESIAN_LAW.byKind[k.kind].toLocaleString("en-US")} in the law pack</span>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Why */}
      <section className="section" style={{ paddingTop: 40 }}>
        <div className="wrap">
          <Reveal className="section-head">
            <p className="eyebrow">Why it is worth it</p>
            <h2 className="h2">The expertise lives in the graph, so the model can be small.</h2>
          </Reveal>
          <div className="grid-3">
            <Reveal className="card why-card">
              <div className="big-num"><CountUp to={81} suffix="%" /></div>
              <h3 className="h3">vs 64% for raw-chunk RAG</h3>
              <p>40 held-out legal cases, same small model (gpt-4o-mini), same prompt. The only difference is what retrieval hands it.</p>
            </Reveal>
            <Reveal className="card why-card" delay={80}>
              <div className="big-num"><CountUp to={26} suffix="×" /></div>
              <h3 className="h3">cheaper than gpt-5, as good on a sample</h3>
              <p>$0.0022 against $0.057 per question; on an 8-case sample the pack scored 14/16, gpt-5 13/16. A sample, not proof, and we say so on the benchmark page.</p>
            </Reveal>
            <Reveal className="card why-card" delay={160}>
              <div className="big-num"><CountUp to={0} /></div>
              <h3 className="h3">chat-model calls to retrieve</h3>
              <p>Lexical, graph and vector channels run in parallel on one SQLite file; vectors cost one embedding call per query, and are optional. A retrieval-only Go binary is 8.3 MB.</p>
            </Reveal>
          </div>

          <Reveal className="card" delay={100}>
            <div className="scroll-x2">
              <table className="compare">
                <thead>
                  <tr><th /><th>Built</th><th>Holds</th><th>When the law changes</th><th>Runs</th></tr>
                </thead>
                <tbody>
                  <tr className="us">
                    <td>OpenPersona pack</td>
                    <td>once, in a controlled run</td>
                    <td>typed, cited units linked by entity</td>
                    <td>retrain only changed chunks; status and dates judged per query</td>
                    <td>in process, Docker, or cloud</td>
                  </tr>
                  <tr>
                    <td>Raw-chunk RAG</td>
                    <td>at index time</td>
                    <td>paragraphs as they were written</td>
                    <td>old and new text compete on similarity</td>
                    <td>a vector database</td>
                  </tr>
                  <tr>
                    <td>Fine-tuning</td>
                    <td>per training job</td>
                    <td>weights, no citations</td>
                    <td>train again</td>
                    <td>where the model runs</td>
                  </tr>
                  <tr>
                    <td>Chat memory</td>
                    <td>continuously, from conversations</td>
                    <td>what users said</td>
                    <td>whatever was said last</td>
                    <td>a memory service</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* For agent builders: the Indonesian Law pack as the proof */}
      <section className="section" id="agents">
        <div className="wrap">
          <Reveal className="section-head">
            <p className="eyebrow">For agent builders</p>
            <h2 className="h2">Don&apos;t prompt the knowledge. Compile it.</h2>
            <p className="lede">
              Most agents carry their expertise in a system prompt and a vector store of raw chunks. Instead, improve the knowledge in the lab, against cases, until the answers hold. Freeze it. Then the model only has to
              read, and a cheap one reads well. Indonesian Law is the proof, ready to download and use today.
            </p>
          </Reveal>
          <Reveal>
            <AgentPitch />
          </Reveal>
        </div>
      </section>

      {/* Hub */}
      <section className="section">
        <div className="wrap">
          <Reveal className="section-head">
            <p className="eyebrow">The Hub</p>
            <h2 className="h2">Grow one. Share it. Download someone else&apos;s.</h2>
            <p className="lede">
              A persona is a file, so it can be published like a model: its card, its training report, its benchmark with
              every answer, and a handover for whoever wires it in.
            </p>
          </Reveal>
          <div className="grid-3">
            {HUB.map((p, i) => (
              <Reveal key={p.id} delay={i * 80}>
                <PersonaCard p={p} featured={i === 0} />
              </Reveal>
            ))}
          </div>
          <div style={{ marginTop: 28 }}>
            <Link className="sbtn" href="/hub">Browse the Hub <span className="arrow">→</span></Link>
          </div>
        </div>
      </section>

      {/* Use */}
      <section className="section">
        <div className="wrap grid-2s" style={{ gap: 48, alignItems: "start" }}>
          <Reveal className="section-head" >
            <p className="eyebrow">Use it</p>
            <h2 className="h2">Your machine or our cloud. Same pack, same API.</h2>
            <p className="lede">
              Every pack runs with the open-source Go library, the CLI, or the server image, and answers the same HTTP,
              gRPC and MCP contract as OpenPersona Cloud. Build a persona in the lab, or bring your own and train it with
              <code>openpersona train</code>.
            </p>
            <div className="hero-cta">
              <Link className="sbtn acc" href="/local">Run it locally <span className="arrow">→</span></Link>
              <CloudButton href="/lab" what="OpenPersona Cloud">Use the cloud</CloudButton>
              <a className="sbtn" href={LINKS.pkgDev} target="_blank" rel="noreferrer">API reference</a>
            </div>
          </Reveal>
          <Reveal delay={120}>
            <CodeTabs tabs={snippets("indonesian-law", "penipuan jual beli online")} />
          </Reveal>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <Reveal className="cta">
            <p className="eyebrow">Open source · Apache-2.0</p>
            <h2 className="h2" style={{ maxWidth: "18ch" }}>Your documents already know the answers.</h2>
            <p className="lede">Give them a shape your agents can use.</p>
            <div className="hero-cta">
              <a className="sbtn acc" href={LINKS.github} target="_blank" rel="noreferrer">Star on GitHub <span className="arrow">→</span></a>
              <Link className="sbtn" href="/hub/indonesian-law">See a trained persona</Link>
            </div>
          </Reveal>
        </div>
      </section>
    </main>
  );
}
