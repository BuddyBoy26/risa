import { json, errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { login } from "@/lib/auth/users";
import { SESSION_COOKIE, SESSION_TTL_S, signSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const isHttps = (req: Request) => (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https";

/** Public: checks the password and sets the signed session cookie. */
export async function POST(req: Request) {
  try {
    const { username, password } = (await req.json()) as { username?: string; password?: string };
    if (!username || !password) return json({ error: "Enter a username and password." }, 400);
    const db = await getDb();
    const u = await login(db, username, password);
    const res = json({ ok: true, role: u.role, home: u.role === "admin" ? "/" : "/me" });
    res.cookies.set(SESSION_COOKIE, await signSession({ uid: u.user_id, u: username.trim().toLowerCase(), r: u.role }), {
      // Secure only over HTTPS: a local `npm run demo` is plain http://localhost, where some browsers (Safari) drop Secure cookies.
      httpOnly: true, sameSite: "lax", secure: isHttps(req), path: "/", maxAge: SESSION_TTL_S,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
