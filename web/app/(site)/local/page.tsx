import Link from "next/link";
import { CodeTabs, Reveal } from "@/components/site/bits";
import { LINKS } from "@/lib/site";
import { snippets } from "@/lib/snippets";

export const metadata = {
  title: "Run locally",
  description: "Run the OpenPersona lab with Docker, or any .persona pack with the Go library, the CLI or the server image.",
};

const LAB = `git clone ${LINKS.githubApp}.git
cd open-persona-app

cp .env.docker.example .env      # add OPENAI_API_KEY (or OPENROUTER_API_KEY)
docker compose up --build        # Postgres + backend + web

# the lab:    http://localhost:3000   (invite code: local)
# the API:    http://localhost:8080   (HTTP, gRPC and MCP)`;

export default function Local() {
  return (
    <main>
      <section className="ph" style={{ paddingBottom: 48 }}>
        <div className="wrap" style={{ display: "grid", gap: 18 }}>
          <p className="eyebrow">Run locally</p>
          <h1 className="h2" style={{ maxWidth: "22ch" }}>Everything the cloud does, on your own machine.</h1>
          <p className="lede">
            The cloud is a convenience, not a requirement. The lab, the trainer and the server are open source; your
            documents and your packs never have to leave your computer.
          </p>
        </div>
      </section>

      <section className="wrap" style={{ paddingTop: 56, paddingBottom: 120 }}>
        <div className="steps">
          <Reveal className="step">
            <span className="step-n">1</span>
            <div>
              <h2 className="h3">The whole lab, with Docker</h2>
              <p>
                Build, train, inspect, test and publish personas in the browser, exactly as on open-persona.vicoworks.com.
                One command starts Postgres, the backend and the web app. You need Docker and a model key for training.
              </p>
              <CodeTabs tabs={[{ id: "lab", label: "docker compose", lang: "sh", code: LAB }]} />
            </div>
          </Reveal>
          <Reveal className="step">
            <span className="step-n">2</span>
            <div>
              <h2 className="h3">Just a pack: download and run</h2>
              <p>
                Got a <code>.persona</code> from the <Link href="/hub">Hub</Link>? Open it in your Go program, chat with it
                from the CLI, or serve it over HTTP, gRPC and MCP with the server image.
              </p>
              <CodeTabs tabs={snippets("indonesian-law", "penipuan jual beli online")} />
            </div>
          </Reveal>
          <Reveal className="step">
            <span className="step-n">3</span>
            <div>
              <h2 className="h3">Train your own, from the command line</h2>
              <p>
                No lab needed: write a spec, point it at a folder of Markdown, and freeze a pack. Training can use any
                OpenAI-compatible model, or hand the extraction to an agent in your coding tool through the handoff backend.
              </p>
              <CodeTabs
                tabs={[
                  {
                    id: "train",
                    label: "openpersona train",
                    lang: "sh",
                    code: `openpersona train -spec spec.json -src ./sources -eval eval.json -out packs/mine.persona

# the material changed: extract and embed only what changed
openpersona train -from packs/mine.persona -spec spec.json -src ./sources -out packs/mine.persona -cache cache.db
openpersona diff  packs/mine-0.1.0.persona packs/mine.persona`,
                  },
                  {
                    id: "handoff",
                    label: "handoff to an agent",
                    lang: "sh",
                    code: `# write the extraction jobs as batch files for an outside model
openpersona train -spec spec.json -src ./sources -out packs/mine.persona -mode handoff -handoff ./handoff

# an agent reads handoff/pending/*.xml and writes handoff/replies/*.json;
# run the same command again: valid replies are accepted, the rest listed for redo`,
                  },
                ]}
              />
            </div>
          </Reveal>
        </div>
        <Reveal className="card" delay={80}>
          <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 320px" }}>
              <h2 className="h3" style={{ marginBottom: 6 }}>Read the docs</h2>
              <p className="soft" style={{ margin: 0 }}>Pack format, HTTP and gRPC contracts, integration into agents, and the design notes.</p>
            </div>
            <a className="sbtn" href={`${LINKS.github}/tree/main/docs`} target="_blank" rel="noreferrer">Docs on GitHub</a>
            <a className="sbtn acc" href={LINKS.goImport} target="_blank" rel="noreferrer">go.vicoworks.com/open-persona</a>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
