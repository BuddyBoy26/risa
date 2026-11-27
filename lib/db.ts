import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Thin database adapter.
 * - DATABASE_URL set  -> Neon serverless Postgres over HTTP.
 * - DATABASE_URL unset -> PGlite (embedded Postgres) persisted in ./.pglite-data, for local dev.
 * Both speak the same SQL, so the rest of the app does not care which one is active.
 */
type Row = Record<string, unknown>;

export interface Db {
  kind: "neon" | "pglite";
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Run statements in one transaction (all-or-nothing). */
  batch(statements: { text: string; params?: unknown[] }[]): Promise<void>;
  /** Run a single statement inside a READ ONLY transaction. */
  readOnly<T = Row>(text: string): Promise<T[]>;
}

const g = globalThis as unknown as { __db?: Promise<Db>; __dbReady?: Promise<void> };

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return {
      kind: "neon",
      query: async <T,>(text: string, params: unknown[] = []) =>
        (await sql.query(text, params)) as unknown as T[],
      batch: async (statements) => {
        if (!statements.length) return;
        await sql.transaction(statements.map((s) => sql.query(s.text, s.params ?? [])));
      },
      readOnly: async <T,>(text: string) => {
        const [rows] = await sql.transaction([sql.query(text)], { readOnly: true });
        return rows as unknown as T[];
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? "/tmp/pglite-data" : path.join(process.cwd(), ".pglite-data"));
  const pg = new PGlite(dir);
  await pg.waitReady;
  return {
    kind: "pglite",
    query: async <T,>(text: string, params: unknown[] = []) =>
      (await pg.query(text, params)).rows as T[],
    batch: async (statements) => {
      await pg.transaction(async (tx) => {
        for (const s of statements) await tx.query(s.text, s.params ?? []);
      });
    },
    readOnly: async <T,>(text: string) => {
      let out: T[] = [];
      await pg.transaction(async (tx) => {
        await tx.query("SET TRANSACTION READ ONLY");
        out = (await tx.query(text)).rows as T[];
      });
      return out;
    },
  };
}

/** Returns a ready database, creating the schema and seeding the original dataset on first use. */
export async function getDb(): Promise<Db> {
  if (!g.__db) g.__db = createDb();
  const db = await g.__db;
  if (!g.__dbReady) {
    g.__dbReady = (async () => {
      const { seedIfEmpty } = await import("./seed");
      await seedIfEmpty(db);
    })().catch((e) => {
      g.__dbReady = undefined;
      throw e;
    });
  }
  await g.__dbReady;
  return db;
}

export function schemaStatements(): string[] {
  const text = readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  return text
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
}
