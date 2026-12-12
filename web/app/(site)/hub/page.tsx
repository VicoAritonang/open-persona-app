import { HubBrowser } from "@/components/site/HubBrowser";
import { CloudButton } from "@/components/site/CloudGate";
import { LINKS } from "@/lib/site";

export const metadata = {
  title: "Hub",
  description: "Download trained persona packs, read their benchmarks, and share your own.",
};

export default function Hub() {
  return (
    <main>
      <section className="ph" style={{ paddingBottom: 48 }}>
        <div className="wrap" style={{ display: "grid", gap: 18 }}>
          <p className="eyebrow">OpenPersona Hub</p>
          <h1 className="h2" style={{ maxWidth: "20ch" }}>Knowledge graphs, trained and shared.</h1>
          <p className="lede">
            Every persona here comes with its card, its training report, its benchmark with every graded answer, and a
            handover file for whoever wires it into a product. Download a pack and run it anywhere the library runs.
          </p>
          <div className="hero-cta">
            <CloudButton href="/lab" what="Publishing to the Hub" className="sbtn acc">Share a persona</CloudButton>
            <a className="sbtn" href={`${LINKS.issues}/new?title=Hub:%20`} target="_blank" rel="noreferrer">Suggest one</a>
          </div>
        </div>
      </section>
      <section className="wrap" style={{ paddingTop: 40, paddingBottom: 120 }}>
        <HubBrowser />
      </section>
    </main>
  );
}
