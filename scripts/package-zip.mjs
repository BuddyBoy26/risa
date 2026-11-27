// Builds submission/sponsor-growth-center.zip: the project's source files, a snapshot of the local database
// (data/db-snapshot.tgz, with all accounts and data) and SUBMISSION.md. Reviewers unzip, `npm install`, `npm run dev`.
//
//   npm run package                 # code + database, no API keys
//   npm run package -- --no-data    # code only (the database is re-created from the dataset on first run)
//   npm run package -- --include-env  # ALSO ships .env.local (your GEMINI_API_KEY) - anyone with the zip can use the key
//
// Stop the dev server first so the database files aren't mid-write.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const root = process.cwd();
const name = "sponsor-growth-center";
const outDir = path.join(root, "submission");
const stage = path.join(outDir, name);
const zip = path.join(outDir, `${name}.zip`);

// Files git tracks plus new files not ignored, minus personal/office files.
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8" })
  .split("\n").filter(Boolean)
  .filter((f) => !/\.(pptx|ppt|key|pdf|docx)$/i.test(f) && !f.startsWith("submission/") && existsSync(f));

// Only this zip and its staging folder: other files in submission/ (e.g. drafts) are kept.
rmSync(stage, { recursive: true, force: true });
rmSync(zip, { force: true });
mkdirSync(stage, { recursive: true });
for (const f of files) {
  mkdirSync(path.dirname(path.join(stage, f)), { recursive: true });
  cpSync(f, path.join(stage, f));
}

if (!args.has("--no-data")) {
  // Export the database with PGlite's own dump (a portable .tgz), not by copying the live folder:
  // a copied folder breaks if the server was ever stopped uncleanly. The app restores it on first start.
  // Goes through the app's own DB code, which repairs a broken folder and seeds an empty one first.
  const { getDb, dumpDatabase, closeDb } = await import("../lib/db.ts");
  const db = await getDb();
  const [counts] = await db.query("SELECT (SELECT count(*) FROM app_users)::int AS users, (SELECT count(*) FROM opportunities)::int AS deals, (SELECT count(*) FROM tasks)::int AS tasks");
  const dump = await dumpDatabase();
  await closeDb();
  writeFileSync(path.join(stage, "data", "db-snapshot.tgz"), Buffer.from(await dump.arrayBuffer()));
  console.log(`database snapshot: ${counts.users} users, ${counts.deals} deals, ${counts.tasks} tasks`);
}
if (args.has("--include-env")) {
  if (!existsSync(".env.local")) throw new Error("No .env.local to include.");
  cpSync(".env.local", path.join(stage, ".env.local"));
  console.warn("WARNING: .env.local (with your API key) is inside the zip. Anyone you send it to can use that key.");
}

// Windows 10+ ships bsdtar, which writes zip files with -a; elsewhere use zip.
// Use Windows' own tar by full path: Git Bash's GNU tar can be first on PATH and can't write zips.
const winTar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
if (process.platform === "win32") execFileSync(winTar, ["-a", "-c", "-f", `${name}.zip`, name], { cwd: outDir, stdio: "inherit" });
else execFileSync("zip", ["-qr", zip, name], { cwd: outDir, stdio: "inherit" });
rmSync(stage, { recursive: true, force: true });

console.log(`${zip}\n${files.length} files${args.has("--no-data") ? "" : " + database"}${args.has("--include-env") ? " + .env.local" : ""}, ${(statSync(zip).size / 1e6).toFixed(1)} MB`);
process.exit(0);
