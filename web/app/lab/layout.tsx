import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { LabNav, SignOut } from "@/components/LabNav";
import { SESSION_COOKIE, apiURL } from "@/lib/backend";
import type { User } from "@/lib/api";
import { LINKS } from "@/lib/site";

export default async function LabLayout({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  const res = await fetch(`${apiURL()}/studio/v1/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (res?.status === 401) redirect("/login");
  const user: User | null = res?.ok ? await res.json() : null;

  return (
    <div className="shell">
      <header className="topbar">
        <Brand href="/lab" />
        <LabNav />
        <div className="row" style={{ marginLeft: "auto", gap: 10 }}>
          {user && <span className="faint" style={{ fontSize: 13 }}>{user.name}</span>}
          <SignOut />
        </div>
      </header>
      <main className="main">
        {!user && (
          <p className="notice wait">
            Sorry, OpenPersona Cloud is switched off right now. Your work is safe. <a href={LINKS.developer} target="_blank" rel="noreferrer">Contact the developer</a>{" "}
            or <Link href="/local">run the lab locally</Link>.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
