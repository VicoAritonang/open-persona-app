import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, apiURL, cookieOptions } from "@/lib/backend";

// POST /api/auth/signup | login | logout: the studio's sign-in, with the
// session token kept in an httpOnly cookie instead of the response body.
export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (!["signup", "login", "logout"].includes(action)) {
    return NextResponse.json({ error: "not found", code: "not_found" }, { status: 404 });
  }
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const res = await fetch(`${apiURL()}/studio/v1/auth/${action}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(action === "logout" && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: action === "logout" ? undefined : await req.text(),
    cache: "no-store",
  });
  if (action === "logout") {
    jar.delete(SESSION_COOKIE);
    return new NextResponse(null, { status: 204 });
  }
  const body = await res.json().catch(() => ({ error: "the studio API did not answer", code: "unavailable" }));
  if (!res.ok) return NextResponse.json(body, { status: res.status });
  const maxAge = Math.max(60, Math.floor((Date.parse(body.expires_at) - Date.now()) / 1000));
  jar.set(SESSION_COOKIE, body.token, cookieOptions(maxAge));
  return NextResponse.json({ user: body.user }, { status: res.status });
}
