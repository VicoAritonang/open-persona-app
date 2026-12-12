"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { auth } from "@/lib/api";

export function LabNav() {
  const path = usePathname();
  const links = [
    { href: "/lab", label: "Personas", active: path === "/lab" || (path.startsWith("/lab/") && !path.startsWith("/lab/keys")) },
    { href: "/lab/keys", label: "API keys", active: path.startsWith("/lab/keys") },
    { href: "/status", label: "Status", active: path === "/status" },
  ];
  return (
    <nav className="nav">
      {links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={l.active ? "page" : undefined}>{l.label}</Link>
      ))}
    </nav>
  );
}

export function SignOut() {
  const router = useRouter();
  return (
    <button className="btn ghost small" onClick={async () => { await auth("logout"); router.replace("/"); router.refresh(); }}>
      Sign out
    </button>
  );
}
