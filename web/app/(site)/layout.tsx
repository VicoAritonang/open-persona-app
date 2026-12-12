import Link from "next/link";
import "../site.css";
import { CloudGateProvider } from "@/components/site/CloudGate";
import { SiteNav, GraphMark } from "@/components/site/SiteNav";
import { LINKS } from "@/lib/site";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site">
      <CloudGateProvider>
        <SiteNav />
        {children}
        <footer className="sfoot">
          <div className="wrap sfoot-in">
            <div style={{ display: "grid", gap: 10 }}>
              <Link href="/" className="sbrand"><GraphMark /><b>OpenPersona</b></Link>
              <span>Knowledge graphs you grow once, freeze into a file, and share.</span>
              <span>Apache-2.0 · built by <a href={LINKS.developer} target="_blank" rel="noreferrer">@VicoAritonang</a></span>
            </div>
            <nav aria-label="Footer">
              <Link href="/#how">How it works</Link>
              <Link href="/hub">Hub</Link>
              <Link href="/local">Run locally</Link>
              <Link href="/status">Status</Link>
              <a href={LINKS.github} target="_blank" rel="noreferrer">GitHub</a>
              <a href={LINKS.pkgDev} target="_blank" rel="noreferrer">pkg.go.dev</a>
            </nav>
          </div>
        </footer>
      </CloudGateProvider>
    </div>
  );
}
