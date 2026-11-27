import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getDb, type Db } from "./db";
import { currentUser, HttpError, type Me } from "./auth/users";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export function errorResponse(e: unknown) {
  if (e instanceof ZodError) return json({ error: "Invalid input", issues: e.issues }, 400);
  if (e instanceof HttpError) return json({ error: e.message }, e.status);
  const msg = e instanceof Error ? e.message : String(e);
  console.error(e);
  return json({ error: msg }, /^Unknown|not found|no history/i.test(msg) ? 404 : 500);
}

/**
 * Wraps a route handler: requires a signed-in user (or an admin), provides a ready DB and the user,
 * and turns validation/permission/other errors into JSON responses.
 */
export function handle<A extends unknown[]>(fn: (db: Db, me: Me, ...args: A) => Promise<unknown>, access: "user" | "admin" = "user") {
  return async (...args: A) => {
    try {
      const db = await getDb();
      const me = await currentUser(db);
      if (!me) return json({ error: "Not signed in" }, 401);
      if (access === "admin" && me.role !== "admin") return json({ error: "Admin only" }, 403);
      const out = await fn(db, me, ...args);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Default "as of" date = last day covered by the dataset. */
export function asOfParam(req: Request, fallback: string) {
  const v = new URL(req.url).searchParams.get("asOf");
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback;
}
