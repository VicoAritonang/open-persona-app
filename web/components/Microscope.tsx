"use client";

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Unit } from "@/lib/api";

// The knowledge graph under the microscope: units are stained by kind and
// joined through the tags they share. Drag to move the slide, scroll (or
// the focus wheel) to magnify, click a unit to read it.

export const KINDS = ["principle", "rule", "procedure", "concept", "reference", "example"] as const;
export const stain = (kind: string) => `var(--k-${KINDS.includes(kind as never) ? kind : "entity"})`;

type Node = SimulationNodeDatum & { id: string; unit?: Unit; tag?: string; degree: number };
type Link = { source: Node | string; target: Node | string };

const MAX_UNITS = 450;

export function Microscope({ units, selected, onSelect, highlight }: {
  units: Unit[];
  selected?: number;
  onSelect: (u: Unit | undefined) => void;
  highlight?: Set<number>;
}) {
  const { nodes, links } = useMemo(() => {
    const shown = units.slice(0, MAX_UNITS);
    const tagUse = new Map<string, number>();
    for (const u of shown) for (const t of new Set(u.tags.map((t) => t.toLowerCase()))) tagUse.set(t, (tagUse.get(t) ?? 0) + 1);
    const nodes: Node[] = shown.map((u) => ({ id: `u${u.id}`, unit: u, degree: 0 }));
    const tagNodes = new Map<string, Node>();
    const links: Link[] = [];
    for (const n of nodes) {
      for (const t of new Set(n.unit!.tags.map((t) => t.toLowerCase()))) {
        if ((tagUse.get(t) ?? 0) < 2) continue; // a tag on one unit links nothing
        let tn = tagNodes.get(t);
        if (!tn) tagNodes.set(t, (tn = { id: `t${t}`, tag: t, degree: 0 }));
        tn.degree++;
        n.degree++;
        links.push({ source: n.id, target: tn.id });
      }
    }
    const all = [...nodes, ...tagNodes.values()];
    const sim = forceSimulation(all)
      .force("charge", forceManyBody().strength((d) => ((d as Node).tag ? -30 : -18)))
      .force("link", forceLink<Node, Link>(links).id((d) => d.id).distance(22).strength(0.5))
      .force("collide", forceCollide<Node>((d) => (d.tag ? 3 : 5)))
      .force("x", forceX(0).strength(0.06))
      .force("y", forceY(0).strength(0.06))
      .stop();
    for (let i = 0; i < 260; i++) sim.tick();
    return { nodes: all, links: links as { source: Node; target: Node }[] };
  }, [units]);

  // Fit the specimen into the field of view.
  const extent = useMemo(() => {
    let m = 10;
    for (const n of nodes) m = Math.max(m, Math.hypot(n.x ?? 0, n.y ?? 0));
    return m * 1.08;
  }, [nodes]);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); }, [units]);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(8, Math.max(0.6, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // Marks are sized to the specimen, so a small graph and a large one read alike.
  const mk = extent / 110;
  const half = extent / zoom;
  const viewBox = `${-half + pan.x} ${-half + pan.y} ${half * 2} ${half * 2}`;
  const scale = (extent * 2) / 640; // svg units per css pixel at zoom 1
  const sel = selected !== undefined ? `u${selected}` : undefined;
  // The selected unit's tags, and every unit sharing one of them, stay lit.
  const { neighbours, lit } = useMemo(() => {
    const neighbours = new Set<string>();
    const lit = new Set<string>();
    if (!sel) return { neighbours, lit };
    for (const l of links) if (l.source.id === sel) neighbours.add(l.target.id);
    for (const l of links) if (neighbours.has(l.target.id)) lit.add(l.source.id);
    return { neighbours, lit };
  }, [links, sel]);

  return (
    <div className="scope">
      <div
        ref={field}
        className="scope-field"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          const k = (scale / zoom) * (640 / (field.current?.clientWidth || 640));
          setPan({ x: d.px - dx * k, y: d.py - dy * k });
        }}
        onPointerUp={() => setTimeout(() => (drag.current = null), 0)}
      >
        <svg viewBox={viewBox} width="100%" height="100%" aria-label={`Knowledge graph: ${units.length} units`}>
          <g stroke="#9aa8b1" strokeOpacity={sel ? 0.12 : 0.28} strokeWidth={(0.5 * mk) / zoom}>
            {links.map((l, i) => (
              <line key={i} x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y}
                strokeOpacity={sel && (l.source.id === sel || l.target.id === sel) ? 0.9 : undefined} />
            ))}
          </g>
          {nodes.map((n) => {
            if (n.tag) {
              const lit = neighbours.has(n.id);
              return (
                <g key={n.id}>
                  <circle cx={n.x} cy={n.y} r={(mk * (1.2 + Math.sqrt(n.degree) * 0.5)) / Math.sqrt(zoom)} fill={lit ? "var(--ink)" : "var(--k-entity)"} />
                  {(lit || (zoom > 2.4 && n.degree > 2)) && (
                    <text x={n.x} y={(n.y ?? 0) - (3 * mk) / zoom} fontSize={(4.2 * mk) / zoom} textAnchor="middle" fill="var(--ink-2)" fontFamily="var(--font-mono), monospace">{n.tag}</text>
                  )}
                </g>
              );
            }
            const u = n.unit!;
            const isSel = n.id === sel;
            const dim = (sel && !isSel && !lit.has(n.id)) || (highlight && !highlight.has(u.id));
            return (
              <circle
                key={n.id}
                cx={n.x}
                cy={n.y}
                r={(mk * (isSel ? 4.2 : 2.8)) / Math.sqrt(zoom)}
                fill={stain(u.kind)}
                fillOpacity={dim ? 0.18 : 0.92}
                stroke={isSel ? "var(--ink)" : "#fff"}
                strokeWidth={(mk * (isSel ? 1.1 : 0.5)) / Math.sqrt(zoom)}
                style={{ cursor: "pointer" }}
                onClick={() => !drag.current?.moved && onSelect(isSel ? undefined : u)}
              >
                <title>{`${u.kind}: ${u.title}`}</title>
              </circle>
            );
          })}
        </svg>
      </div>
      <div className="row" style={{ position: "absolute", right: 0, bottom: 0, gap: 6 }}>
        <span className="label">{zoom.toFixed(1)}×</span>
        <button className="btn ghost small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.6, z / 1.4))}>−</button>
        <button className="btn ghost small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(8, z * 1.4))}>+</button>
        <button className="btn ghost small" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Reset</button>
      </div>
      {units.length > MAX_UNITS && (
        <p className="label" style={{ position: "absolute", left: 0, bottom: 0 }}>showing {MAX_UNITS} of {units.length} units</p>
      )}
    </div>
  );
}

