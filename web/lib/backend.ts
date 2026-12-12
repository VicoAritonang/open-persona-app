// Server-side only: where the backend runs and how the session travels.
// The browser holds the session in an httpOnly cookie; route handlers in
// app/api turn it into the bearer token the studio API expects.

export const SESSION_COOKIE = "op_session";

function base(name: string, fallback?: string): string {
  const v = process.env[name] || (fallback ? process.env[fallback] : undefined);
  if (!v) throw new Error(`${name} is not set`);
  return v.replace(/\/+$/, "");
}

/** The studio API for ordinary calls (Lambda). */
export const apiURL = () => base("OPENPERSONA_API_URL");

/** The streaming host (EC2): playground answers stream from here. */
export const streamURL = () => base("OPENPERSONA_STREAM_URL", "OPENPERSONA_API_URL");

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  // OPENPERSONA_INSECURE_COOKIES=1: the local Docker lab, served over plain http.
  secure: process.env.NODE_ENV === "production" && process.env.OPENPERSONA_INSECURE_COOKIES !== "1",
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});
