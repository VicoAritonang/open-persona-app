import { cookies } from "next/headers";
import { SESSION_COOKIE, apiURL, streamURL } from "@/lib/backend";

// /api/studio/<path> forwards to the studio API with the session cookie as
// the bearer token. Playground answers go to the streaming host, and their
// server-sent events are passed through as they arrive.

export const maxDuration = 300;

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) {
    return Response.json({ error: "sign in first", code: "unauthenticated" }, { status: 401 });
  }
  const url = new URL(req.url);
  const streaming = path.at(-1) === "chat";
  const target = `${streaming ? streamURL() : apiURL()}/studio/v1/${path.map(encodeURIComponent).join("/")}${url.search}`;
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: hasBody ? await req.text() : undefined,
      cache: "no-store",
      signal: req.signal,
    });
  } catch {
    return Response.json({ error: "the studio API did not answer; try again", code: "unavailable" }, { status: 502 });
  }
  const headers = new Headers();
  for (const h of ["content-type", "cache-control"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    headers.set("X-Accel-Buffering", "no");
  }
  return new Response(res.body, { status: res.status, headers });
}

export { forward as GET, forward as POST, forward as PUT, forward as DELETE };
