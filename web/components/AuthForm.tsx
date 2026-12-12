"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { auth, APIError } from "@/lib/api";
import { Brand } from "./Brand";
import { cloudIsUp } from "./site/CloudGate";
import { LINKS } from "@/lib/site";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";
  // The hosted service is switched off between demos: say so before anyone types.
  const [down, setDown] = useState(false);
  useEffect(() => {
    cloudIsUp().then((up) => setDown(!up));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setErr("");
    try {
      await auth(mode, Object.fromEntries(f.entries()));
      const next = params.get("next");
      router.replace(next?.startsWith("/lab") ? next : "/lab");
      router.refresh();
    } catch (e) {
      setErr(e instanceof APIError ? e.message : "The lab did not answer. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <form onSubmit={submit} className="panel panel-pad stack" style={{ width: "100%", maxWidth: 400, gap: 18 }}>
        <Brand />
        <div>
          <h1 className="display" style={{ fontSize: 28 }}>{signup ? "Create an account" : "Sign in"}</h1>
          <p className="muted" style={{ margin: "6px 0 0" }}>
            {signup ? "The lab is in private preview: you need an invite code." : "Welcome back to the bench."}
          </p>
        </div>
        {signup && (
          <label className="field">
            <span>Name</span>
            <input className="input" name="name" autoComplete="name" />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input className="input" name="email" type="email" required autoComplete="email" />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" required minLength={8} maxLength={72}
            autoComplete={signup ? "new-password" : "current-password"} />
          {signup && <small>At least 8 characters.</small>}
        </label>
        {signup && (
          <label className="field">
            <span>Invite code</span>
            <input className="input mono" name="invite" required autoComplete="off" />
          </label>
        )}
        {down && (
          <p className="notice wait" role="status" style={{ margin: 0 }}>
            Sorry, OpenPersona Cloud is switched off right now. <a href={LINKS.developer} target="_blank" rel="noreferrer">Contact the developer</a> or{" "}
            <Link href="/local">run the lab locally</Link>.
          </p>
        )}
        {err && <p className="notice error" role="alert" style={{ margin: 0 }}>{err}</p>}
        <button className="btn" disabled={busy} style={{ justifyContent: "center" }}>
          {busy ? (signup ? "Creating…" : "Signing in…") : signup ? "Create account" : "Sign in"}
        </button>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {signup ? <>Have an account? <Link href="/login">Sign in</Link></> : <>New here? <Link href="/signup">Create an account</Link></>}
        </p>
      </form>
    </div>
  );
}
