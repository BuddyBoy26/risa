import type { NextConfig } from "next";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Next.js never lets .env.local override a variable already set in the OS environment.
// For this project's own keys, the project file should win (e.g. a machine-wide GEMINI_API_KEY
// from another project would otherwise silently take precedence).
const PROJECT_KEYS = ["GEMINI_API_KEY", "GEMINI_MODEL", "DATABASE_URL", "AUTH_SECRET", "ADMIN_PASSWORD", "MEMBER_PASSWORD"];
const envFile = join(process.cwd(), ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (!m || !PROJECT_KEYS.includes(m[1])) continue;
    const v = m[2].replace(/^(["'])(.*)\1$/, "$2");
    if (v) process.env[m[1]] = v;
  }
}

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingIncludes: { "/api/**": ["./data/seed/**", "./db/**"] },
};

export default nextConfig;
