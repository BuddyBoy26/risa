import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getDb, type Db } from "./db";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

/** Wraps a route handler: provides a ready DB and turns validation/other errors into JSON responses. */
export function handle<A extends unknown[]>(fn: (db: Db, ...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const db = await getDb();
      const out = await fn(db, ...args);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      if (e instanceof ZodError) return json({ error: "Invalid input", issues: e.issues }, 400);
      const msg = e instanceof Error ? e.message : String(e);
      console.error(e);
      return json({ error: msg }, /^Unknown|not found|no history/i.test(msg) ? 404 : 500);
    }
  };
}

/** Default "as of" date = last day covered by the dataset. */
export function asOfParam(req: Request, fallback: string) {
  const v = new URL(req.url).searchParams.get("asOf");
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback;
}
