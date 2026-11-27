import { handle } from "@/lib/api";
import { resetAll } from "@/lib/seed";
/** Restores the original dataset and default app data (tasks, budgets); clears edits, cash log and decisions. */
export const POST = handle(async (db) => { await resetAll(db); return { ok: true }; }, "admin");
