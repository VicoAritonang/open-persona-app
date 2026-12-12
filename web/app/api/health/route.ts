import { apiURL, streamURL } from "@/lib/backend";

// GET /api/health: the backend's /health on each tier, asked from the
// server (no key, no session), with how long each took to answer.

export const dynamic = "force-dynamic";

async function probe(name: string, base: string) {
  const start = Date.now();
  try {
    const res = await fetch(`${base}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    const report = await res.json().catch(() => null);
    return { name, host: new URL(base).host, reachable: true, http: res.status, rtt_ms: Date.now() - start, report };
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return { name, host: new URL(base).host, reachable: false, rtt_ms: Date.now() - start, error: timeout ? "no answer within 6 s" : "could not connect" };
  }
}

export async function GET() {
  const api = apiURL();
  const stream = streamURL();
  const tiers = api === stream
    ? [await probe("API and streaming", api)]
    : await Promise.all([probe("API", api), probe("Streaming", stream)]);
  return Response.json({ tiers, checked_at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
