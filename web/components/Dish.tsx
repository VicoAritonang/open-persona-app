"use client";

import { useMemo } from "react";

// The petri dish: every chunk of training material is a colony on the
// plate, laid out on a sunflower spiral. Colonies grow as the extractor
// reads them; once the units are assembled the colonies link into a graph
// (the hyphae), and the finished plate takes the crystal-violet stain.

type Props = {
  total: number; // chunks
  done: number;
  stage?: string; // extracting, assembling, embedding, evaluating, publishing, done
  failed?: boolean;
  seed?: string;
  caption?: React.ReactNode;
};

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const MAX_COLONIES = 240;
const LINKED = new Set(["assembling", "embedding", "evaluating", "publishing", "done"]);

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function Dish({ total, done, stage = "", failed = false, seed = "plate", caption }: Props) {
  const n = Math.max(1, Math.min(total || 24, MAX_COLONIES));
  const per = total > MAX_COLONIES ? total / MAX_COLONIES : 1; // chunks per colony
  const grown = total ? Math.min(n, Math.round(done / per)) : 0;
  const linked = LINKED.has(stage);
  const stained = stage === "done";

  const colonies = useMemo(() => {
    const rand = rng(seed);
    const R = 142; // usable radius inside the rim
    const c = R / Math.sqrt(n + 1);
    return Array.from({ length: n }, (_, i) => {
      const r = c * Math.sqrt(i + 0.6);
      const a = i * GOLDEN;
      return {
        x: 180 + r * Math.cos(a) + (rand() - 0.5) * c * 0.35,
        y: 180 + r * Math.sin(a) + (rand() - 0.5) * c * 0.35,
        s: Math.max(2.2, c * (0.26 + rand() * 0.22)),
        lobes: 3 + Math.floor(rand() * 3),
        turn: rand() * Math.PI,
      };
    });
  }, [n, seed]);

  const hyphae = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < colonies.length; i++) {
      for (const step of [8, 13, 21]) if (i - step >= 0) out.push([i, i - step]);
    }
    return out;
  }, [colonies]);

  const tint = failed ? "var(--safranin)" : stained ? "var(--violet)" : "#c98f1b";
  const tintSoft = failed ? "#e9a3b4" : stained ? "#a596ea" : "#ecc66f";

  return (
    <figure style={{ margin: 0 }}>
      <svg className="dish" viewBox="0 0 360 360" role="img" aria-label={`Petri dish: ${done} of ${total} chunks read, ${stage || "waiting"}`}>
        <defs>
          <radialGradient id="agar" cx="45%" cy="40%" r="65%">
            <stop offset="0%" stopColor="#fbf3dd" />
            <stop offset="70%" stopColor="#f6e6bd" />
            <stop offset="100%" stopColor="#eed49a" />
          </radialGradient>
          <radialGradient id="glare" cx="30%" cy="22%" r="40%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* the plate: rim, agar, a printed scale on the base */}
        <circle cx="180" cy="180" r="172" fill="#fff" stroke="var(--line)" strokeWidth="1.5" />
        <circle cx="180" cy="180" r="160" fill="url(#agar)" stroke="#e0c48a" strokeWidth="1" />
        {Array.from({ length: 72 }, (_, i) => {
          const a = (i / 72) * Math.PI * 2;
          const long = i % 6 === 0;
          return (
            <line key={i} x1={180 + Math.cos(a) * 166} y1={180 + Math.sin(a) * 166}
              x2={180 + Math.cos(a) * (long ? 172 : 169)} y2={180 + Math.sin(a) * (long ? 172 : 169)}
              stroke="var(--ink-3)" strokeWidth={long ? 1 : 0.6} />
          );
        })}
        <g opacity={linked ? 0.75 : 0}>
          {hyphae.map(([a, b], i) => {
            const on = linked && a < grown && b < grown;
            return (
              <line key={i} className="hypha" data-on={on ? 1 : 0} pathLength={1}
                x1={colonies[a].x} y1={colonies[a].y} x2={colonies[b].x} y2={colonies[b].y}
                stroke={stained ? "var(--violet)" : "#b98a2c"} strokeWidth="0.7"
                style={{ transitionDelay: `${(i % 40) * 18}ms` }} />
            );
          })}
        </g>
        {colonies.map((c, i) => {
          const on = i < grown;
          const pts = Array.from({ length: c.lobes * 2 }, (_, k) => {
            const a = c.turn + (k / (c.lobes * 2)) * Math.PI * 2;
            const r = c.s * (k % 2 ? 0.78 : 1);
            return `${(c.x + Math.cos(a) * r).toFixed(1)},${(c.y + Math.sin(a) * r).toFixed(1)}`;
          });
          return (
            <g key={i} className="colony" data-on={on ? 1 : 0} style={{ transitionDelay: `${(i % 12) * 30}ms` }}>
              <polygon points={pts.join(" ")} fill={on ? tintSoft : "#e8d3a0"} strokeLinejoin="round" stroke={on ? tint : "#dcc187"} strokeWidth={on ? 1 : 0.5} />
              {on && <circle cx={c.x} cy={c.y} r={c.s * 0.32} fill={tint} />}
            </g>
          );
        })}
        <circle cx="180" cy="180" r="160" fill="url(#glare)" pointerEvents="none" />
        {stage && stage !== "done" && !failed && (
          <circle className="pulse" cx="180" cy="180" r="164" fill="none" stroke="var(--agar)" strokeWidth="2" />
        )}
      </svg>
      {caption && <figcaption style={{ textAlign: "center", marginTop: 10 }}>{caption}</figcaption>}
    </figure>
  );
}
