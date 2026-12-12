"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ParticleDrift from "./ParticleDrift";
import { CopyButton } from "./bits";
import { GO_GET } from "@/lib/site";

// The particle field is the graph before training: loose facts drifting,
// linking only when they come close. Fewer particles on small screens, so
// phones keep their frame rate and the field keeps its density.
function densityFor(w: number, h: number) {
  return Math.round(Math.min(280, Math.max(70, ((w * h) / (1440 * 900)) * 260)));
}

export function Hero() {
  const [density, setDensity] = useState(200);
  useEffect(() => {
    const on = () => setDensity(densityFor(window.innerWidth, window.innerHeight));
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  return (
    <section className="hero">
      <ParticleDrift
        className="hero-field"
        style={{ position: "absolute", inset: 0, width: "auto", height: "auto" }}
        background="#030509"
        baseColor="#C9D2E3"
        accentColor="#E8F45C"
        density={density}
        dotSize={4}
        speed={34}
        direction={0}
        hover={200}
        linkDistance={170}
        linkThickness={1}
      />
      <div className="wrap hero-in">
        <Link href="/hub/indonesian-law" className="badge fade-up" style={{ animationDelay: "80ms" }}>
          <b>New</b> on the Hub: Indonesian Law, cited to the article →
        </Link>
        <h1 className="mega">
          <span className="line"><span style={{ animationDelay: "120ms" }}>Grow a knowledge graph</span></span>
          <span className="line"><span style={{ animationDelay: "220ms" }}>from your documents.</span></span>
          <span className="line"><span style={{ animationDelay: "320ms" }}>Ship it as <em className="hl">one file.</em></span></span>
        </h1>
        <p className="lede fade-up" style={{ animationDelay: "520ms" }}>
          OpenPersona compiles handbooks, policies and law into a graph of cited rules, procedures and concepts in one
          controlled training run. Freeze it into a <code>.persona</code> pack, run it in your Go program, in Docker or in
          the cloud, and share it on the Hub.
        </p>
        <div className="hero-cta fade-up" style={{ animationDelay: "650ms" }}>
          <a className="sbtn acc" href="#how">Watch how it works <span className="arrow">↓</span></a>
          <Link className="sbtn" href="/hub">Browse the Hub</Link>
          <span className="install">
            <span><span className="dollar">$</span> {GO_GET.replace("@latest", "")}</span>
            <CopyButton text={GO_GET} />
          </span>
        </div>
        <div className="hero-stats fade-up" style={{ animationDelay: "800ms" }}>
          <div><b className="tnum">46,151</b><span>units in the Indonesian Law pack</span></div>
          <div><b className="tnum">81%</b><span>on held-out legal cases</span></div>
          <div><b className="tnum">26×</b><span>cheaper than gpt-5, as good on a sample</span></div>
          <div><b className="tnum">0</b><span>chat-model calls to retrieve</span></div>
        </div>
      </div>
      <a className="scroll-cue" href="#how" aria-label="Scroll to the explainer">
        <span>Scroll</span>
        <i />
      </a>
    </section>
  );
}
