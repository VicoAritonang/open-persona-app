"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { LINKS } from "@/lib/site";

// Everything that needs the hosted service goes through here: the gate asks
// /api/cloud, goes on when the cloud answers, and otherwise says it is
// switched off and how to run the same thing locally.

type Gate = (target: { href?: string; what: string }) => void;
const GateContext = createContext<Gate>(() => {});
export const useCloudGate = () => useContext(GateContext);

let known: { up: boolean; at: number } | null = null;

export async function cloudIsUp(): Promise<boolean> {
  if (known && Date.now() - known.at < 30_000) return known.up;
  try {
    const res = await fetch("/api/cloud", { cache: "no-store", signal: AbortSignal.timeout(7000) });
    const body = await res.json();
    known = { up: Boolean(body.up), at: Date.now() };
  } catch {
    known = { up: false, at: Date.now() };
  }
  return known.up;
}

type State = { phase: "checking" | "down"; what: string } | null;

export function CloudGateProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>(null);
  const ticket = useRef(0);

  const gate = useCallback<Gate>(
    async ({ href, what }) => {
      const mine = ++ticket.current;
      setState({ phase: "checking", what });
      const up = await cloudIsUp();
      if (mine !== ticket.current) return; // closed or replaced meanwhile
      if (up && href) {
        setState(null);
        router.push(href);
      } else {
        setState({ phase: "down", what });
      }
    },
    [router],
  );

  const close = useCallback(() => {
    ticket.current++;
    setState(null);
  }, []);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, close]);

  return (
    <GateContext.Provider value={gate}>
      {children}
      {state && <CloudNotice phase={state.phase} what={state.what} onClose={close} />}
    </GateContext.Provider>
  );
}

function CloudNotice({ phase, what, onClose }: { phase: "checking" | "down"; what: string; onClose: () => void }) {
  return (
    <div className="gate-backdrop" onClick={onClose}>
      <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title" onClick={(e) => e.stopPropagation()}>
        <div className="gate-orbit" aria-hidden data-phase={phase}>
          <i /><i /><i />
        </div>
        {phase === "checking" ? (
          <>
            <p className="eyebrow">{what}</p>
            <h2 id="gate-title" className="h3">Reaching OpenPersona Cloud…</h2>
            <p className="soft">Checking whether the hosted service is awake.</p>
          </>
        ) : (
          <>
            <p className="eyebrow" style={{ color: "var(--warn)" }}>Service switched off</p>
            <h2 id="gate-title" className="h3">Sorry, OpenPersona Cloud is switched off right now.</h2>
            <p className="soft">
              The hosted service runs on demand. To use <b>{what}</b>, contact the developer to switch it on,
              or run the same thing on your own machine: the lab with Docker, or any <code>.persona</code> pack with the library.
            </p>
            <div className="gate-actions">
              <Link className="sbtn acc" href="/local" onClick={onClose}>Run it locally</Link>
              <a className="sbtn" href={LINKS.developer} target="_blank" rel="noreferrer">Contact the developer</a>
            </div>
          </>
        )}
        <button className="gate-x" onClick={onClose} aria-label="Close">×</button>
      </div>
    </div>
  );
}

/** A button that leads to the hosted service, through the gate. */
export function CloudButton({ href, what, className = "sbtn", children }: { href?: string; what: string; className?: string; children: React.ReactNode }) {
  const gate = useCloudGate();
  return (
    <button type="button" className={className} onClick={() => gate({ href, what })}>
      {children}
    </button>
  );
}
