import { apiURL } from "@/lib/backend";

// GET /api/cloud: is the hosted service answering right now? The public pages
// ask before they send anyone into the lab or to the cloud API, because the
// backend is switched off between demos. OPENPERSONA_CLOUD=off says so
// without probing.

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (process.env.OPENPERSONA_CLOUD === "off") return Response.json({ up: false, reason: "off" }, { headers });
  let base: string;
  try {
    base = apiURL();
  } catch {
    return Response.json({ up: false, reason: "unconfigured" }, { headers });
  }
  try {
    const res = await fetch(`${base}/health`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    const report = await res.json().catch(() => null);
    return Response.json({ up: res.ok && report?.status === "ok" }, { headers });
  } catch {
    return Response.json({ up: false, reason: "unreachable" }, { headers });
  }
}
