"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Kind } from "@/lib/site";

// The explainer, told like a short animated film: six chapters on one sticky
// stage, scrubbed by scroll. Each chapter starts where the one before it
// ends (the graph grown in 02 is the one frozen in 03 and searched in 04),
// and a subtitle line narrates what is on screen.

const W = 1200;
const H = 640;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KC: Record<Kind, string> = {
  rule: "var(--k-rule)",
  concept: "var(--k-concept)",
  reference: "var(--k-reference)",
  principle: "var(--k-principle)",
  procedure: "var(--k-procedure)",
  example: "var(--k-example)",
};

type GNode = { x: number; y: number; r: number; kind: Kind };

// A small stand-in for the real graph: the mix of kinds follows the Indonesian Law pack's
// (rules dominate), nudged so the rare kinds are still visible.
function buildGraph() {
  const R = rng(20261207);
  const mix: [Kind, number][] = [["rule", 30], ["concept", 13], ["reference", 9], ["principle", 5], ["procedure", 5], ["example", 4]];
  const kinds = mix.flatMap(([k, n]) => Array<Kind>(n).fill(k));
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const nodes: GNode[] = [];
  let guard = 0;
  while (nodes.length < kinds.length && guard++ < 20000) {
    const a = R() * Math.PI * 2;
    const d = Math.sqrt(R());
    const x = 890 + Math.cos(a) * d * 240;
    const y = 330 + Math.sin(a) * d * 230;
    if (nodes.every((n) => (n.x - x) ** 2 + (n.y - y) ** 2 > 40 * 40)) {
      const kind = kinds[nodes.length];
      nodes.push({ x, y, kind, r: kind === "rule" ? 6 + R() * 3 : 7 + R() * 4 });
    }
  }
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  nodes.forEach((n, i) => {
    const near = nodes
      .map((m, j) => ({ j, d: (m.x - n.x) ** 2 + (m.y - n.y) ** 2 }))
      .filter((o) => o.j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2);
    for (const { j } of near) {
      const k = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(k)) {
        seen.add(k);
        edges.push([i, j]);
      }
    }
  });
  // The walk a question takes: from the unit nearest the question, breadth first.
  const entry = nodes.reduce((best, n, i) => ((n.x - 700) ** 2 + (n.y - 220) ** 2 < (nodes[best].x - 700) ** 2 + (nodes[best].y - 220) ** 2 ? i : best), 0);
  const parent = new Map<number, number>([[entry, -1]]);
  const order = [entry];
  for (let q = 0; q < order.length && order.length < 7; q++) {
    for (const [a, b] of edges) {
      const o = a === order[q] ? b : b === order[q] ? a : -1;
      if (o >= 0 && !parent.has(o) && order.length < 7) {
        parent.set(o, order[q]);
        order.push(o);
      }
    }
  }
  // One neighbour of the walk that cites repealed law: found, then ranked down.
  const stale = edges
    .map(([a, b]) => (order.includes(a) && !order.includes(b) ? b : order.includes(b) && !order.includes(a) ? a : -1))
    .find((i) => i >= 0) ?? 0;
  return { nodes, edges, order, parent, stale };
}

const CHAPTERS = [
  {
    title: "The problem",
    lines: [
      [0, "Indonesian law is 178 statutes, codes and guides: about 18 million characters."],
      [0.38, "No context window holds that. Paste in what fits, and the rest is gone."],
      [0.72, "So teams pay for the biggest model and hope it remembers. Often it doesn't."],
    ],
  },
  {
    title: "Grow the graph",
    lines: [
      [0, "In a controlled training run, an extraction model reads every chunk exactly once."],
      [0.36, "Out come units, not summaries: rules, procedures, concepts and references, each citing its article."],
      [0.66, "Units that mention the same thing are linked. The Indonesian Law pack: 46,151 units, 44,427 entities."],
    ],
  },
  {
    title: "Freeze it",
    lines: [
      [0, "Then the graph is frozen."],
      [0.3, "One .persona file: units, links and embeddings in a single SQLite file."],
      [0.68, "Versioned like code. Diffed like code. Shipped like code."],
    ],
  },
  {
    title: "Ask it",
    lines: [
      [0, "A question comes in, in plain language."],
      [0.28, "Retrieval walks the graph without a chat model, and ranks repealed law down."],
      [0.62, "Only what this question needs reaches the model: a few thousand tokens."],
    ],
  },
  {
    title: "Why it works",
    lines: [
      [0, "On 40 held-out cases, a small model with the graph scored 81%. With raw-chunk RAG: 64%."],
      [0.5, "On a sample of 8, it matched gpt-5 with no graph, at 1/26 of the cost per question."],
    ],
  },
  {
    title: "Ship it anywhere",
    lines: [
      [0, "Run the pack inside your Go program, in a Docker container, or on OpenPersona Cloud."],
      [0.55, "One contract everywhere: HTTP, gRPC and MCP. Then share it on the Hub."],
    ],
  },
] as const;

const N = CHAPTERS.length;
const VH_PER_CHAPTER = 125;

export function Film() {
  const ref = useRef<HTMLElement>(null);
  const [g, setG] = useState(0); // 0..N: chapter index + progress in it

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const range = el.offsetHeight - window.innerHeight;
      setG(clamp(-r.top / Math.max(range, 1)) * N);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, []);

  const jump = useCallback((i: number) => {
    const el = ref.current;
    if (!el) return;
    const range = el.offsetHeight - window.innerHeight;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (range * (i + 0.02)) / N, behavior: "smooth" });
  }, []);

  const ch = Math.min(N - 1, Math.floor(g));
  // The last fifth of each chapter holds its final frame, so it can be read.
  const t = clamp((g - ch) * 1.22);
  const chapter = CHAPTERS[ch];
  let line = 0;
  chapter.lines.forEach(([at], i) => {
    if (t >= at) line = i;
  });

  return (
    <section ref={ref} id="how" className="film" style={{ height: `${N * VH_PER_CHAPTER + 100}vh` }} aria-label="How OpenPersona works">
      <div className="film-sticky">
        <div className="film-top">
          <div className="film-chapters" role="tablist" aria-label="Chapters">
            {CHAPTERS.map((c, i) => (
              <button key={c.title} role="tab" aria-selected={i === ch} onClick={() => jump(i)} title={c.title}>
                <i style={{ transform: `scaleX(${i < ch ? 1 : i === ch ? t : 0})` }} />
                <span>{String(i + 1).padStart(2, "0")} {c.title}</span>
              </button>
            ))}
          </div>
          <div className="film-title" key={ch}>
            <span className="film-num">{String(ch + 1).padStart(2, "0")}</span>
            <span className="film-name">{chapter.title}</span>
          </div>
        </div>

        <div className="film-stage">
          <Stage ch={ch} t={t} />
        </div>

        <p className="film-caption" key={`${ch}-${line}`} aria-live="polite">
          {chapter.lines[line][1].split(" ").map((w, i) => (
            <span key={i} style={{ animationDelay: `${i * 32}ms` }}>{w} </span>
          ))}
        </p>
      </div>
    </section>
  );
}

function Stage({ ch, t }: { ch: number; t: number }) {
  const graph = useMemo(buildGraph, []);
  const layer = (k: number) => ({ opacity: ch === k ? 1 : 0, transition: "opacity .45s ease", pointerEvents: "none" as const });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="film-svg" role="img" aria-label={CHAPTERS[ch].title}>
      <defs>
        <radialGradient id="glow">
          <stop offset="0" stopColor="var(--acc)" stopOpacity=".55" />
          <stop offset="1" stopColor="var(--acc)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="filegrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a2130" />
          <stop offset="1" stopColor="#0d1119" />
        </linearGradient>
      </defs>
      <g style={layer(0)}><Problem t={ch === 0 ? t : ch > 0 ? 1 : 0} /></g>
      <g style={layer(1)}><Grow t={ch === 1 ? t : ch > 1 ? 1 : 0} /></g>
      <g style={{ opacity: ch >= 1 && ch <= 3 ? 1 : 0, transition: "opacity .45s ease" }}>
        <GraphLayer graph={graph} ch={ch} t={t} />
      </g>
      <g style={{ opacity: ch === 2 || ch === 3 ? 1 : 0, transition: "opacity .45s ease" }}>
        <PackCard ch={ch} t={t} />
      </g>
      <g style={layer(3)}><Ask graph={graph} t={ch === 3 ? t : ch > 3 ? 1 : 0} /></g>
      <g style={layer(4)}><Results t={ch === 4 ? t : ch > 4 ? 1 : 0} /></g>
      <g style={layer(5)}><Ship t={ch === 5 ? t : 0} /></g>
    </svg>
  );
}

/* 01: 178 sources do not fit a context window. */
const SOURCES = 178;
function Problem({ t }: { t: number }) {
  const cols = 13;
  const tile = (i: number) => ({ x: 70 + (i % cols) * 32, y: 70 + Math.floor(i / cols) * 34 });
  const FLY = 40;
  const FIT = 24;
  const flying = Array.from({ length: FLY }, (_, k) => Math.min(SOURCES - 1, Math.floor((k * SOURCES) / FLY) + 2));
  const flySet = new Set(flying);
  const box = { x: 720, y: 210, w: 410, h: 190 };
  const slot = (k: number) => ({ x: box.x + 26 + (k % 8) * 47, y: box.y + 28 + Math.floor(k / 8) * 52 });
  const spill = (k: number) => ({ x: box.x + 10 + ((k - FIT) % 8) * 50 + (k % 2) * 8, y: box.y + box.h + 70 + Math.floor((k - FIT) / 8) * 30 + (k % 3) * 6 });
  const fill = seg(t, 0.1, 0.62);
  return (
    <g>
      {Array.from({ length: SOURCES }, (_, i) => {
        if (flySet.has(i)) return null;
        const p = tile(i);
        return <rect key={i} x={p.x} y={p.y} width={24} height={28} rx={3} className="doc-tile" />;
      })}
      {flying.map((src, k) => {
        const s = tile(src);
        const start = 0.08 + (0.5 * k) / FLY;
        const e = ease(seg(t, start, start + 0.2));
        const d = k < FIT ? slot(k) : spill(k);
        const x = lerp(s.x, d.x, e);
        const y = lerp(s.y, d.y, e) - Math.sin(e * Math.PI) * 60;
        const over = k >= FIT && e > 0.98;
        return (
          <rect key={`f${k}`} x={x} y={y} width={24} height={28} rx={3}
            className={over ? "doc-tile lost" : e > 0 ? "doc-tile moving" : "doc-tile"}
            transform={over ? `rotate(${(k % 5) * 9 - 18} ${x + 12} ${y + 14})` : undefined} />
        );
      })}
      <text x={70} y={612} className="svg-label">{SOURCES} sources · ~18 million characters</text>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={10} className="ctx-box" style={{ strokeDashoffset: 0 }} />
      <text x={box.x} y={box.y - 16} className="svg-label">a model's context window</text>
      <text x={box.x + box.w} y={box.y - 16} textAnchor="end" className="svg-label tnum" style={{ fill: fill > 0.9 ? "var(--bad)" : undefined }}>
        {Math.round(fill * 100)}% full
      </text>
      <g style={{ opacity: seg(t, 0.5, 0.62) }}>
        <text x={box.x} y={box.y + box.h + 44} className="svg-label" style={{ fill: "var(--bad)" }}>✕ did not fit: forgotten</text>
      </g>
      <g style={{ opacity: seg(t, 0.72, 0.85), transform: `translateY(${(1 - ease(seg(t, 0.72, 0.85))) * 12}px)` }}>
        <rect x={box.x} y={96} width={box.w} height={62} rx={31} className="price" />
        <text x={box.x + 30} y={134} className="svg-strong">bigger model</text>
        <text x={box.x + box.w - 30} y={134} textAnchor="end" className="svg-strong tnum" style={{ fill: "var(--bad)" }}>$0.057 / question</text>
      </g>
    </g>
  );
}

/* 02: documents are chunked, read once, and turned into units. */
const DOCS = ["UU 1/2023 · KUHP", "UU 20/2025 · KUHAP", "KUHPerdata", "Kompilasi Hukum Islam", "+ 191 more sources"];
const LENS = { x: 488, y: 330 };

function Grow({ t }: { t: number }) {
  const chunks = 16;
  return (
    <g>
      {DOCS.map((d, i) => {
        const e = ease(seg(t, i * 0.03, 0.12 + i * 0.03));
        return (
          <g key={d} style={{ opacity: e, transform: `translateX(${(1 - e) * -20}px)` }}>
            <rect x={60} y={150 + i * 72} width={250} height={56} rx={8} className="doc-card" />
            <rect x={76} y={166 + i * 72} width={6} height={24} rx={2} style={{ fill: i < 4 ? "var(--fg-3)" : "transparent" }} />
            <text x={96} y={185 + i * 72} className="svg-small">{d}</text>
          </g>
        );
      })}
      {Array.from({ length: chunks }, (_, k) => {
        const start = 0.1 + (0.46 * k) / chunks;
        const e = ease(seg(t, start, start + 0.1));
        if (e <= 0 || e >= 1) return null;
        const sy = 178 + (k % 5) * 72;
        return <rect key={k} x={lerp(312, LENS.x - 20, e)} y={lerp(sy, LENS.y - 5, e)} width={40} height={10} rx={3} className="chunk" style={{ opacity: 1 - e * 0.6 }} />;
      })}
      <circle cx={LENS.x} cy={LENS.y} r={70} fill="url(#glow)" style={{ opacity: seg(t, 0.08, 0.2) * (0.6 + 0.4 * Math.sin(t * 40)) }} />
      <circle cx={LENS.x} cy={LENS.y} r={46} className="lens" style={{ opacity: seg(t, 0.05, 0.15) }} />
      <text x={LENS.x} y={LENS.y + 6} textAnchor="middle" className="svg-tiny" style={{ opacity: seg(t, 0.05, 0.15), fill: "var(--fg)" }}>read once</text>
      <text x={LENS.x} y={LENS.y + 84} textAnchor="middle" className="svg-tiny sm-hide" style={{ opacity: seg(t, 0.1, 0.2) }}>extraction model</text>
      <g className="sm-hide" style={{ opacity: seg(t, 0.3, 0.42) }}>
        {(["rule", "concept", "reference", "principle", "procedure", "example"] as Kind[]).map((k, i) => (
          <g key={k} transform={`translate(${650 + (i % 3) * 170} ${40 + Math.floor(i / 3) * 28})`}>
            <circle r={6} cy={-5} style={{ fill: KC[k] }} />
            <text x={14} className="svg-tiny">{k}</text>
          </g>
        ))}
      </g>
      <g style={{ opacity: seg(t, 0.12, 0.22) }}>
        <text x={650} y={612} className="svg-tiny">chunks read</text>
        <text x={650} y={590} className="svg-num tnum">{fmt(11267 * seg(t, 0.12, 0.62))}</text>
        <text x={830} y={612} className="svg-tiny">units</text>
        <text x={830} y={590} className="svg-num tnum">{fmt(46151 * seg(t, 0.15, 0.68))}</text>
        <text x={990} y={612} className="svg-tiny">entities linked</text>
        <text x={990} y={590} className="svg-num tnum">{fmt(44427 * seg(t, 0.58, 0.86))}</text>
      </g>
    </g>
  );
}

type Graph = ReturnType<typeof buildGraph>;
const CORE = { x: 600, y: 318 };

/* The graph itself, from its growth (02) through freezing (03) to the search (04). */
function GraphLayer({ graph, ch, t }: { graph: Graph; ch: number; t: number }) {
  const { nodes, edges, order, parent, stale } = graph;
  const lit = new Map(order.map((n, i) => [n, i]));
  const pos = (i: number) => {
    const n = nodes[i];
    if (ch <= 1) {
      const s = 0.14 + (0.44 * i) / nodes.length;
      const e = ease(seg(t, s, s + 0.12));
      return { x: lerp(LENS.x, n.x, e), y: lerp(LENS.y, n.y, e), o: e > 0 ? 1 : 0, s: 0.4 + 0.6 * e };
    }
    if (ch === 2) {
      const c = ease(seg(t, 0.04, 0.42));
      return { x: lerp(n.x, CORE.x, c), y: lerp(n.y, CORE.y, c), o: 1 - seg(t, 0.36, 0.46), s: 1 - 0.6 * c };
    }
    const o = ease(seg(t, 0.02, 0.24));
    return { x: lerp(CORE.x, n.x, o), y: lerp(CORE.y, n.y, o), o, s: 0.4 + 0.6 * o };
  };
  const P = nodes.map((_, i) => pos(i));
  const edgeOp = ch <= 1 ? 1 : ch === 2 ? 1 - seg(t, 0, 0.25) : seg(t, 0.14, 0.28);
  const searching = ch === 3;
  const litAt = (i: number) => (searching && lit.has(i) ? seg(t, 0.3 + lit.get(i)! * 0.035, 0.34 + lit.get(i)! * 0.035) : 0);
  const dim = searching ? 1 - 0.55 * seg(t, 0.28, 0.36) : 1;
  return (
    <g>
      {edges.map(([a, b], k) => {
        const draw = ch <= 1 ? seg(t, 0.56 + (0.26 * k) / edges.length, 0.62 + (0.26 * k) / edges.length) : 1;
        if (draw <= 0) return null;
        const onPath = searching && ((parent.get(a) === b || parent.get(b) === a) && lit.has(a) && lit.has(b));
        const hot = onPath ? Math.min(litAt(a), litAt(b)) : 0;
        return (
          <line key={k} x1={P[a].x} y1={P[a].y} x2={lerp(P[a].x, P[b].x, draw)} y2={lerp(P[a].y, P[b].y, draw)}
            className="edge" style={{ opacity: edgeOp * (hot > 0 ? 1 : dim * 0.9), stroke: hot > 0 ? "var(--acc)" : undefined, strokeWidth: hot > 0 ? 2.4 : undefined }} />
        );
      })}
      {nodes.map((n, i) => {
        const p = P[i];
        if (p.o <= 0) return null;
        const l = litAt(i);
        const isStale = searching && i === stale;
        const staleOn = isStale ? seg(t, 0.54, 0.6) : 0;
        return (
          <g key={i} style={{ opacity: p.o * (l > 0 ? 1 : isStale ? 1 : dim) }}>
            {l > 0 && <circle cx={p.x} cy={p.y} r={n.r * 3.2 * l} fill="url(#glow)" />}
            <circle cx={p.x} cy={p.y} r={n.r * p.s * (1 + 0.35 * l)}
              style={{ fill: l > 0.5 ? "var(--acc)" : KC[n.kind], opacity: isStale ? 1 - 0.6 * staleOn : 1 }} />
            {isStale && staleOn > 0 && (
              <g style={{ opacity: staleOn }}>
                <line x1={p.x - 9} y1={p.y - 9} x2={p.x + 9} y2={p.y + 9} className="strike" />
                <line x1={p.x + 9} y1={p.y - 9} x2={p.x - 9} y2={p.y + 9} className="strike" />
              </g>
            )}
          </g>
        );
      })}
      {searching && <AskLabels graph={graph} P={P} t={t} />}
    </g>
  );
}

const FOUND = [
  "Pasal 492 UU 1/2023 · penipuan",
  "Pasal 28(1) UU ITE · transaksi elektronik",
  "Laporan polisi · KUHAP 2025",
  "Gugatan sederhana · ganti rugi",
];

function AskLabels({ graph, P, t }: { graph: Graph; P: { x: number; y: number }[]; t: number }) {
  const { order, stale } = graph;
  return (
    <g className="sm-hide">
      {order.slice(0, FOUND.length).map((n, i) => {
        // One label at a time, as the walk reaches each unit.
        const at = 0.32 + i * 0.06;
        const o = seg(t, at, at + 0.02) * (1 - seg(t, at + 0.06, at + 0.08));
        const right = P[n].x < 930;
        return (
          <g key={n} style={{ opacity: o }}>
            <rect x={right ? P[n].x + 16 : P[n].x - 16 - FOUND[i].length * 7.6 - 18} y={P[n].y - 15} width={FOUND[i].length * 7.6 + 18} height={30} rx={15} className="tag-pill" />
            <text x={right ? P[n].x + 24 : P[n].x - 24} y={P[n].y + 5} textAnchor={right ? "start" : "end"} className="svg-tiny" style={{ fill: "var(--fg)" }}>{FOUND[i]}</text>
          </g>
        );
      })}
      <g style={{ opacity: seg(t, 0.56, 0.58) * (1 - seg(t, 0.66, 0.7)) }}>
        <text x={P[stale].x} y={P[stale].y + 34} textAnchor="middle" className="svg-tiny" style={{ fill: "var(--bad)" }}>Pasal 378 KUHP lama · repealed · ×0.4</text>
      </g>
    </g>
  );
}

/* 03: the frozen pack. */
function PackCard({ ch, t }: { ch: number; t: number }) {
  const show = ch === 2 ? ease(seg(t, 0.36, 0.6)) : 1 - ease(seg(t, 0, 0.16));
  const chips = ch === 2 ? seg(t, 0.62, 0.86) : 1 - seg(t, 0, 0.1);
  if (show <= 0 && chips <= 0) return null;
  const x = CORE.x - 150;
  const y = CORE.y - 190;
  const rows = [
    ["units", "46,151"],
    ["entities", "44,427"],
    ["sources", "178"],
    ["embeddings", "OpenAI 3-small"],
    ["built-in eval", "66 / 66"],
  ];
  return (
    <g>
      <g style={{ opacity: show, transform: `scale(${0.85 + 0.15 * show})`, transformOrigin: `${CORE.x}px ${CORE.y}px` }}>
        <path d={`M${x} ${y + 12} q0 -12 12 -12 h236 l52 52 v316 q0 12 -12 12 h-276 q-12 0 -12 -12 z`} fill="url(#filegrad)" className="file" />
        <path d={`M${x + 248} ${y} v40 q0 12 12 12 h40`} className="file-fold" />
        <circle cx={x + 40} cy={y + 52} r={14} style={{ fill: "var(--acc)" }} />
        <text x={x + 66} y={y + 47} className="svg-strong">indonesian-law.persona</text>
        <text x={x + 66} y={y + 69} className="svg-tiny">v1.0.0 · frozen 2026-12-12</text>
        {rows.map(([k, v], i) => (
          <g key={k}>
            <line x1={x + 24} x2={x + 276} y1={y + 110 + i * 46} y2={y + 110 + i * 46} className="rule-line" />
            <text x={x + 24} y={y + 138 + i * 46} className="svg-tiny">{k}</text>
            <text x={x + 276} y={y + 138 + i * 46} textAnchor="end" className="svg-small tnum" style={{ fill: "var(--fg)" }}>{v}</text>
          </g>
        ))}
      </g>
      <g style={{ opacity: chips }} className="sm-hide">
        {[
          ["one SQLite file", 120, 180],
          ["pure Go, no cgo", 120, 260],
          ["read-only at runtime", 120, 340],
          ["openpersona diff v1 v2", 860, 180],
          ["retrain only what changed", 860, 260],
          ["validity by date (as_of)", 860, 340],
        ].map(([label, cx, cy], i) => (
          <g key={label as string} style={{ transform: `translateY(${(1 - ease(clamp(chips * 1.6 - i * 0.12))) * 10}px)` }}>
            <rect x={cx as number} y={(cy as number) - 22} width={230} height={40} rx={20} className="tag-pill" />
            <text x={(cx as number) + 115} y={(cy as number) + 3} textAnchor="middle" className="svg-tiny" style={{ fill: "var(--fg)" }}>{label}</text>
          </g>
        ))}
      </g>
    </g>
  );
}

/* 04: a question, the context it gets, the answer. */
function Ask({ graph, t }: { graph: Graph; t: number }) {
  const q = ease(seg(t, 0.04, 0.18));
  const beam = seg(t, 0.2, 0.3);
  const entry = graph.nodes[graph.order[0]];
  const ctx = ease(seg(t, 0.6, 0.74));
  const ans = seg(t, 0.8, 0.98);
  const answer = "Laporkan ke polisi dengan bukti transfer dan percakapan. Penipuan: Pasal 492 UU 1/2023, paling lama 4 tahun…";
  return (
    <g>
      <g style={{ opacity: q, transform: `translateY(${(1 - q) * 14}px)` }}>
        <rect x={50} y={60} width={440} height={104} rx={18} className="bubble-user" />
        <text x={74} y={96} className="svg-small" style={{ fill: "var(--fg)" }}>Saya ditipu jual beli online Rp8 juta.</text>
        <text x={74} y={122} className="svg-small" style={{ fill: "var(--fg)" }}>Apa langkah hukumnya?</text>
        <text x={74} y={148} className="svg-tiny sm-hide">“I was scammed Rp8M buying online. What can I do?”</text>
      </g>
      {beam > 0 && beam < 1 && (
        <line x1={490} y1={112} x2={lerp(490, entry.x, beam)} y2={lerp(112, entry.y, beam)} className="beam" />
      )}
      <g style={{ opacity: ctx, transform: `translateY(${(1 - ctx) * 16}px)` }}>
        <rect x={50} y={196} width={440} height={238} rx={14} className="ctx-card" />
        <text x={74} y={230} className="svg-tiny">context for the model</text>
        <text x={466} y={230} textAnchor="end" className="svg-tiny tnum" style={{ fill: "var(--acc)" }}>≈ 3k tokens</text>
        {FOUND.map((f, i) => (
          <g key={f} style={{ opacity: seg(t, 0.64 + i * 0.03, 0.7 + i * 0.03) }}>
            <circle cx={82} cy={262 + i * 38} r={5} style={{ fill: "var(--acc)" }} />
            <text x={98} y={267 + i * 38} className="svg-small" style={{ fill: "var(--fg)" }}>{f}</text>
          </g>
        ))}
        <text x={74} y={418} className="svg-tiny sm-hide">from 20M characters · no chat model to search</text>
      </g>
      <g style={{ opacity: seg(t, 0.78, 0.84) }}>
        <rect x={50} y={462} width={440} height={118} rx={18} className="bubble-ans" />
        <rect x={74} y={480} width={112} height={26} rx={13} className="model-chip" />
        <text x={130} y={498} textAnchor="middle" className="svg-tiny" style={{ fill: "var(--acc-ink)" }}>gpt-4o-mini</text>
        <Typed text={answer} p={ans} x={74} y={532} width={48} />
      </g>
    </g>
  );
}

function Typed({ text, p, x, y, width }: { text: string; p: number; x: number; y: number; width: number }) {
  const shown = text.slice(0, Math.round(text.length * p));
  const lines: string[] = [];
  let cur = "";
  for (const w of shown.split(" ")) {
    if ((cur + " " + w).trim().length > width) {
      lines.push(cur.trim());
      cur = w;
    } else cur += " " + w;
  }
  lines.push(cur.trim());
  return (
    <>
      {lines.slice(0, 2).map((l, i) => (
        <text key={i} x={x} y={y + i * 24} className="svg-small" style={{ fill: "var(--fg)" }}>{l}</text>
      ))}
    </>
  );
}

/* 05: the measurements. */
function Results({ t }: { t: number }) {
  const bar = (v: number, p: number) => 560 * v * ease(p);
  const a = seg(t, 0.04, 0.3);
  const d = seg(t, 0.12, 0.38);
  const ca = seg(t, 0.5, 0.7);
  const cb = seg(t, 0.55, 0.8);
  const big = ease(seg(t, 0.72, 0.9));
  return (
    <g>
      <text x={60} y={74} className="svg-label">Held-out benchmark · 40 legal cases never used for tuning</text>
      <text x={60} y={128} className="svg-small" style={{ fill: "var(--fg)" }}>gpt-4o-mini + Indonesian Law pack</text>
      <rect x={470} y={106} width={bar(0.81, a)} height={30} rx={6} style={{ fill: "var(--acc)" }} />
      <text x={482 + bar(0.81, a)} y={128} className="svg-strong tnum">{Math.round(81 * ease(a))}%</text>
      <text x={60} y={184} className="svg-small">gpt-4o-mini + raw-chunk RAG</text>
      <rect x={470} y={162} width={bar(0.64, d)} height={30} rx={6} style={{ fill: "var(--fg-3)" }} />
      <text x={482 + bar(0.64, d)} y={184} className="svg-strong tnum" style={{ fill: "var(--fg-2)" }}>{Math.round(64 * ease(d))}%</text>

      <g style={{ opacity: seg(t, 0.42, 0.5) }}>
        <text x={60} y={276} className="svg-label">Same 8 cases against a frontier model · cost per question</text>
        <text x={60} y={330} className="svg-small" style={{ fill: "var(--fg)" }}>gpt-4o-mini + graph · 14/16</text>
        <rect x={470} y={308} width={Math.max(4, 560 * (0.0022 / 0.057) * ease(ca))} height={30} rx={6} style={{ fill: "var(--acc)" }} />
        <text x={470 + 560 * (0.0022 / 0.057) + 14} y={330} className="svg-strong tnum" style={{ opacity: ca }}>$0.0022</text>
        <text x={60} y={386} className="svg-small">gpt-5, no graph · 13/16</text>
        <rect x={470} y={364} width={560 * ease(cb)} height={30} rx={6} style={{ fill: "var(--bad)" }} />
        <text x={470 + 560 * ease(cb) + 14} y={386} className="svg-strong tnum" style={{ fill: "var(--fg-2)", opacity: cb }}>$0.057</text>
      </g>

      <g style={{ opacity: big, transform: `translateY(${(1 - big) * 20}px)` }}>
        <text x={60} y={528} className="svg-huge">26×</text>
        <text x={420} y={482} className="svg-strong">cheaper per question</text>
        <text x={420} y={514} className="svg-small">for the same score on the sample, and 15 points</text>
        <text x={420} y={540} className="svg-small">above raw-chunk RAG with the same small model.</text>
      </g>
      <text x={60} y={616} className="svg-tiny sm-hide" style={{ opacity: big }}>
        Graded 0–2 by Claude Opus against keys checked in the statute texts. 8 cases are a sample, not statistical proof.
      </text>
    </g>
  );
}

/* 06: one pack, three places to run it. */
function Ship({ t }: { t: number }) {
  const from = { x: 380, y: 320 };
  const dests = [
    { y: 60, title: "In your Go program", code: 'local.Open("indonesian-law.persona", …)', note: "no server, no network" },
    { y: 250, title: "In a Docker container", code: "openpersona serve -personas ./packs", note: "HTTP · gRPC · MCP on one port" },
    { y: 440, title: "On OpenPersona Cloud", code: "POST /v1/personas/indonesian-law/knowledge", note: "API keys, usage, streaming" },
  ];
  const f = ease(seg(t, 0, 0.14));
  return (
    <g>
      <g style={{ opacity: f, transform: `translateX(${(1 - f) * -20}px)` }}>
        <path d="M120 236 q0 -12 12 -12 h188 l48 48 v124 q0 12 -12 12 h-224 q-12 0 -12 -12 z" fill="url(#filegrad)" className="file" />
        <circle cx={158} cy={276} r={13} style={{ fill: "var(--acc)" }} />
        <text x={182} y={282} className="svg-strong">indonesian-law.persona</text>
        <text x={144} y={330} className="svg-tiny">one file · 584 MB</text>
        <text x={144} y={356} className="svg-tiny">the same pack everywhere</text>
      </g>
      {dests.map((d, i) => {
        const to = { x: 660, y: d.y + 65 };
        const p = ease(seg(t, 0.12 + i * 0.12, 0.38 + i * 0.12));
        const c1 = { x: from.x + 140, y: from.y };
        const c2 = { x: to.x - 140, y: to.y };
        const path = `M${from.x} ${from.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}`;
        const card = ease(seg(t, 0.3 + i * 0.12, 0.44 + i * 0.12));
        const dot = (t * 2.2 + i * 0.33) % 1;
        const bz = (a: number, b: number, c: number, e: number, u: number) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * b + 3 * (1 - u) * u * u * c + u ** 3 * e;
        return (
          <g key={d.title}>
            <path d={path} pathLength={1} className="route" style={{ strokeDasharray: 1, strokeDashoffset: 1 - p }} />
            {card > 0.9 && (
              <circle cx={bz(from.x, c1.x, c2.x, to.x, dot)} cy={bz(from.y, c1.y, c2.y, to.y, dot)} r={4} style={{ fill: "var(--acc)" }} />
            )}
            <g style={{ opacity: card, transform: `translateX(${(1 - card) * 18}px)` }}>
              <rect x={660} y={d.y} width={480} height={130} rx={14} className="dest" />
              <text x={688} y={d.y + 40} className="svg-strong">{d.title}</text>
              <text x={688} y={d.y + 76} className="svg-code">{d.code}</text>
              <text x={688} y={d.y + 108} className="svg-tiny">{d.note}</text>
            </g>
          </g>
        );
      })}
      <g style={{ opacity: seg(t, 0.74, 0.9) }}>
        <rect x={120} y={460} width={248} height={44} rx={22} className="hub-pill" />
        <text x={244} y={488} textAnchor="middle" className="svg-small" style={{ fill: "var(--acc-ink)", fontWeight: 600 }}>share it on the Hub →</text>
      </g>
    </g>
  );
}
