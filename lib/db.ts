import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Thin database adapter.
 * - DATABASE_URL set  -> Neon serverless Postgres over HTTP.
 * - DATABASE_URL unset -> PGlite (embedded Postgres) persisted in ./.pglite-data. On first start it is restored
 *   from data/db-snapshot.tgz when that exists (the submission zip ships one), else built from the dataset.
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

const g = globalThis as unknown as {
  __db?: Promise<Db>; __dbReady?: Promise<void>; __dbCloseHooked?: boolean;
  __pg?: { close(): Promise<void>; dumpDataDir(c?: "gzip" | "none" | "auto"): Promise<Blob> };
};

export const SNAPSHOT_PATH = path.join(process.cwd(), "data", "db-snapshot.tgz");

/**
 * PGlite is single-process: two running copies of the app on one folder (e.g. two `npm run dev`)
 * would both write to it and corrupt it. A `<dir>.lock` file holds the owner's PID; a dead owner's lock is ignored.
 */
function claimLock(dir: string) {
  const lock = `${dir}.lock`;
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8").trim());
    let alive = false;
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); alive = true; } catch { alive = false; }
    }
    if (alive) {
      throw new Error(`The database is already in use by another running copy of this app (process ${pid}). Stop that one first (Ctrl+C in its terminal), then reload.`);
    }
  }
  writeFileSync(lock, String(process.pid));
  process.once("exit", () => {
    try { if (readFileSync(lock, "utf8").trim() === String(process.pid)) rmSync(lock); } catch {}
  });
}

/**
 * Opens the embedded database folder. A missing or empty folder is restored from the snapshot (if any).
 * A folder that won't open (e.g. the process was killed mid-write) is moved aside, not deleted, and rebuilt,
 * so the app always starts. Ctrl+C / termination closes the database cleanly.
 */
async function openPglite(dir: string) {
  const { PGlite } = await import("@electric-sql/pglite");
  claimLock(dir);
  const fresh = () => !existsSync(dir) || readdirSync(dir).length === 0;
  const create = async () => {
    const snap = existsSync(SNAPSHOT_PATH) ? new Blob([readFileSync(SNAPSHOT_PATH)]) : undefined;
    if (snap) console.log(`[db] restoring ${dir} from data/db-snapshot.tgz`);
    const pg = new PGlite(dir, snap ? { loadDataDir: snap } : {});
    await pg.waitReady;
    return pg;
  };
  let pg;
  if (fresh()) pg = await create();
  else {
    try {
      pg = new PGlite(dir);
      await pg.waitReady;
    } catch (e) {
      const aside = `${dir}.broken-${Date.now()}`;
      console.error(`[db] ${dir} could not be opened (${(e as Error).message}); moved it to ${aside} and rebuilding.`);
      try {
        renameSync(dir, aside);
      } catch {
        // Windows: the failed instance still holds the folder, so it can't be renamed. Copy it aside, then delete it.
        cpSync(dir, aside, { recursive: true });
        rmSync(dir, { recursive: true, force: true });
      }
      pg = await create();
    }
  }
  g.__pg = pg;
  if (!g.__dbCloseHooked) {
    g.__dbCloseHooked = true;
    const close = () => { pg.close().catch(() => {}).finally(() => process.exit(0)); };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  }
  return pg;
}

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
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? "/tmp/pglite-data" : path.join(process.cwd(), ".pglite-data"));
  const pg = await openPglite(dir);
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

/** For scripts: a portable gzip snapshot of the embedded database (repaired and seeded first if needed). */
export async function dumpDatabase(): Promise<Blob> {
  await getDb();
  if (!g.__pg) throw new Error("Snapshots need the embedded database: leave DATABASE_URL empty.");
  return g.__pg.dumpDataDir("gzip");
}

/** For scripts: close the embedded database cleanly so its folder stays consistent. */
export async function closeDb() {
  await g.__pg?.close();
}
