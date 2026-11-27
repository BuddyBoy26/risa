/**
 * Signed session cookie. Edge-safe (Web Crypto only) so middleware can verify it too.
 * Token = base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload, AUTH_SECRET)).
 * The token only proves who signed in; role and active status are re-read from the DB on every API call.
 */
export const SESSION_COOKIE = "sgc_session";
export const SESSION_TTL_S = 60 * 60 * 12; // 12 hours

export type Role = "admin" | "member";
export interface SessionPayload { uid: number; u: string; r: Role; exp: number }

const DEV_SECRET = "dev-only-insecure-secret-change-me";

function secret() {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return s;
  // A hosted deployment must set its own secret. A local run (npm run dev, or a local npm start from the
  // submission zip) uses a fixed fallback: fine on one machine, but anyone who knows it could forge a cookie.
  if (process.env.VERCEL) throw new Error("AUTH_SECRET must be set (16+ chars) on a hosted deployment.");
  return DEV_SECRET;
}

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function hmac(data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export async function signSession(p: Omit<SessionPayload, "exp">) {
  const body = b64url(enc.encode(JSON.stringify({ ...p, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S })));
  return `${body}.${await hmac(body)}`;
}

export async function verifySession(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = await hmac(body);
  // constant-time compare
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body))) as SessionPayload;
    if (!p.exp || p.exp < Date.now() / 1000) return null;
    return p;
  } catch {
    return null;
  }
}
