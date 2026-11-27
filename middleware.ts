import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/session";

/**
 * First gate: no valid session -> /login (pages) or 401 (API).
 * API routes still re-check the user, role and active flag against the DB on every call.
 */
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    return session ? NextResponse.redirect(new URL(session.r === "admin" ? "/" : "/me", req.url)) : NextResponse.next();
  }
  if (!session) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  // Role checks are NOT done here: the cookie's role can be stale after an admin changes it.
  // API routes check the live role from the DB; the /admin page redirects using the live role from /api/meta.
  return NextResponse.next();
}

export const config = {
  // Everything except the login API, Next internals and static files.
  matcher: ["/((?!api/auth/login|api/auth/logout|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};
