"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LINKS } from "@/lib/site";
import { CloudButton } from "./CloudGate";

export function GraphMark({ size = 22 }: { size?: number }) {
  // Three units and the links between them: the smallest knowledge graph.
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M6 7 L17 5.5 L12 18 Z" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.3" />
      <circle cx="6" cy="7" r="2.6" fill="var(--k-principle)" />
      <circle cx="17" cy="5.5" r="2.1" fill="var(--k-concept)" />
      <circle cx="12" cy="18" r="3.1" fill="var(--acc)" />
    </svg>
  );
}

export function GitHubIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const NAV = [
  { href: "/#how", label: "How it works", match: () => false },
  { href: "/hub", label: "Hub", match: (p: string) => p.startsWith("/hub") },
  { href: "/local", label: "Run locally", match: (p: string) => p === "/local" },
  { href: `${LINKS.github}/tree/main/docs`, label: "Docs", external: true, match: () => false },
];

export function SiteNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header className="snav" data-scrolled={scrolled || open ? "1" : "0"} data-open={open ? "1" : "0"}>
      <div className="snav-in">
        <Link href="/" className="sbrand" aria-label="OpenPersona home">
          <GraphMark />
          <b>OpenPersona</b>
        </Link>
        <nav className="snav-links" aria-label="Main">
          {NAV.map((n) =>
            n.external ? (
              <a key={n.href} href={n.href} target="_blank" rel="noreferrer">{n.label}</a>
            ) : (
              <Link key={n.href} href={n.href} aria-current={n.match(path) ? "page" : undefined}>{n.label}</Link>
            ),
          )}
        </nav>
        <div className="snav-right">
          <a className="gopill" href={LINKS.goImport} target="_blank" rel="noreferrer" title="go.vicoworks.com/open-persona">
            <span className="go">Go</span>
            <span className="path">go.vicoworks.com/open-persona</span>
          </a>
          <a className="iconbtn" href={LINKS.github} target="_blank" rel="noreferrer" aria-label="OpenPersona on GitHub">
            <GitHubIcon />
            <span className="iconbtn-label">GitHub</span>
          </a>
          <CloudButton href="/lab" what="The lab" className="sbtn acc small hide-sm">Open the lab</CloudButton>
          <button className="burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <i /><i />
          </button>
        </div>
      </div>
      {open && (
        <nav className="snav-sheet" aria-label="Main">
          {NAV.map((n) =>
            n.external ? (
              <a key={n.href} href={n.href} target="_blank" rel="noreferrer">{n.label}</a>
            ) : (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)}>{n.label}</Link>
            ),
          )}
          <a href={LINKS.goImport} target="_blank" rel="noreferrer">Go package</a>
          <CloudButton href="/lab" what="The lab" className="sbtn acc">Open the lab</CloudButton>
        </nav>
      )}
    </header>
  );
}
