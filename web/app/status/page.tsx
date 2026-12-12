"use client";

import { useEffect, useState } from "react";
import { Brand } from "@/components/Brand";

type Check = { status: "ok" | "down" | "off"; latency_ms?: number; model?: string; error?: string };
type Report = {
  status: "ok" | "down";
  tier: string;
  version: string;
  region?: string;
  function?: string;
  memory_mb?: string;
  uptime_s: number;
  cold_start: boolean;
  packs_open: number;
  checks: Record<string, Check>;
};
type Tier = { name: string; host: string; reachable: boolean; http?: number; rtt_ms: number; report?: Report | null; error?: string };

const EVERY = 15;

function uptime(s: number) {
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`;
}

const light = (ok: boolean | "off") => (ok === "off" ? "var(--line)" : ok ? "var(--violet)" : "var(--safranin)");

export default function Status() {
  const [tiers, setTiers] = useState<Tier[]>();
  const [checked, setChecked] = useState<string>();
  const [err, setErr] = useState("");
  const [left, setLeft] = useState(EVERY);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        const body = await r.json();
        if (alive) { setTiers(body.tiers); setChecked(body.checked_at); setErr(""); }
      } catch {
        if (alive) setErr("This page could not reach the web server.");
      }
      if (alive) setLeft(EVERY);
    };
    load();
    const poll = setInterval(load, EVERY * 1000);
    const tick = setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000);
    return () => { alive = false; clearInterval(poll); clearInterval(tick); };
  }, []);

  const allOK = tiers?.every((t) => t.reachable && t.report?.status === "ok");

  return (
    <div className="shell">
      <header className="topbar"><Brand /></header>
      <main className="main stack" style={{ gap: 28, maxWidth: 1000 }}>
        <div className="spread" style={{ alignItems: "flex-end" }}>
          <div>
            <p className="label">Instruments</p>
            <h1 className="display" style={{ fontSize: 40 }}>Status</h1>
          </div>
          <span className="label">{checked ? `checked ${new Date(checked).toLocaleTimeString()} · next in ${left} s` : "checking…"}</span>
        </div>
        {err && <p className="notice error" style={{ margin: 0 }}>{err}</p>}
        {tiers && (
          <p className={`notice ${allOK ? "ok" : "error"}`} style={{ margin: 0 }}>
            {allOK ? "Everything answers. Personas, training and the Lab are available." : "Something does not answer. Details below; requests to that part fail until it recovers."}
          </p>
        )}
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          {(tiers ?? []).map((t) => <Instrument key={t.name} t={t} />)}
        </div>
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          Each tier serves <span className="mono">GET /health</span> without an API key. The database check is cached for 5 seconds, so polling costs nothing.
        </p>
      </main>
    </div>
  );
}

function Instrument({ t }: { t: Tier }) {
  const r = t.report;
  const ok = t.reachable && r?.status === "ok";
  return (
    <section className="panel panel-pad stack" style={{ gap: 14, borderTop: `4px solid ${light(ok)}` }}>
      <div className="spread">
        <div>
          <h2 className="display" style={{ fontSize: 22 }}>{t.name}</h2>
          <span className="mono faint" style={{ fontSize: 12 }}>{t.host}</span>
        </div>
        <span className="chip"><i className="dot" style={{ background: light(ok) }} />{!t.reachable ? "unreachable" : r?.status ?? `HTTP ${t.http}`}</span>
      </div>
      {!t.reachable && <p className="notice error" style={{ margin: 0 }}>{t.error}</p>}
      {r && (
        <>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", margin: 0, fontSize: 14 }}>
            <dt className="label">Tier</dt><dd className="mono" style={{ margin: 0 }}>{r.tier}{r.function ? ` · ${r.function}` : ""}{r.memory_mb ? ` · ${r.memory_mb} MB` : ""}</dd>
            <dt className="label">Version</dt><dd className="mono" style={{ margin: 0 }}>{r.version}</dd>
            {r.region && <><dt className="label">Region</dt><dd className="mono" style={{ margin: 0 }}>{r.region}</dd></>}
            <dt className="label">Uptime</dt><dd className="mono" style={{ margin: 0 }}>{uptime(r.uptime_s)}{r.cold_start ? " · cold start" : ""}</dd>
            <dt className="label">Round trip</dt><dd className="mono" style={{ margin: 0 }}>{t.rtt_ms} ms from the web server</dd>
            <dt className="label">Packs open</dt><dd className="mono" style={{ margin: 0 }}>{r.packs_open}</dd>
          </dl>
          <div className="stack" style={{ gap: 6 }}>
            {Object.entries(r.checks).sort(([a], [b]) => (a === "database" ? -1 : b === "database" ? 1 : a.localeCompare(b))).map(([name, c]) => (
              <div key={name} className="spread" style={{ borderTop: "1px dashed var(--line)", paddingTop: 6 }}>
                <span className="row" style={{ gap: 8 }}><i className="dot" style={{ background: light(c.status === "off" ? "off" : c.status === "ok") }} />{name}</span>
                <span className="mono faint" style={{ fontSize: 12 }}>
                  {c.status === "off" ? "off" : c.error ?? (c.latency_ms !== undefined ? `${c.latency_ms} ms` : c.model)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
