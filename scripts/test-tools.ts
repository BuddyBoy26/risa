// Exercises every Copilot tool against the local DB without calling Gemini.
// Run: node --import tsx scripts/test-tools.ts
import { getDb } from "../lib/db";
import { makeToolCtx, runTool, TOOLS } from "../lib/copilot/tools";

const cases: [string, Record<string, unknown>][] = [
  ["get_overview", {}],
  ["get_overview", { as_of: "2025-03-14" }],
  ["get_funnel", { campaign: "Warm Partner Introductions" }],
  ["get_funnel", { owner: "riya", industry: "Mobility" }],
  ["compare_campaigns", { as_of: "2025-03-20" }],
  ["get_pipeline", { stage: "negotiating", owner: "Meera Iyer" }],
  ["get_breakdown", { by: "industry" }],
  ["get_trend", { metric: "confirmed", from: "2025-03-01", to: "2025-04-12", step_days: 14 }],
  ["compare_dates", { from: "2025-03-01", to: "2025-03-31" }],
  ["get_brand", { query: "Beardo" }],
  ["get_brand", { query: "Nonexistent Brand" }],
  ["list_tasks", { status: "open" }],
  ["list_cash_and_decisions", {}],
  ["get_definitions_and_rules", {}],
  ["run_readonly_sql", { query: "SELECT industry, COUNT(*) AS n FROM brands GROUP BY industry ORDER BY n DESC" }],
  ["run_readonly_sql", { query: "DELETE FROM tasks" }],
  ["run_readonly_sql", { query: "SELECT 1; DROP TABLE tasks" }],
  ["calculate", { expression: "(28 - 24) / 0.6", label: "negotiating deals needed" }],
  ["calculate", { expression: "process.exit()" }],
  ["get_funnel", { campaign: "TikTok Ads" }],
  ["propose_create_task", { title: "Ask confirmed partners for 3 warm intros each", owner: "Riya", due_date: "2025-04-25", priority: "high", linked_type: "campaign", linked_id: "Warm Partner Introductions" }],
  ["propose_create_task", { title: "x", due_date: "tomorrow" }],
  ["propose_stage_change", { opportunity_id: "O027", stage: "partner_confirmed", confirmed_value_inr: 150000 }],
  ["propose_cash_receipt", { opportunity_id: "O011", amount_inr: 95000, received_on: "2025-04-15" }],
  ["propose_decision", { campaign: "SC01", decision: "stop", rationale: "0 of 11 opportunities confirmed" }],
];

(async () => {
  const db = await getDb();
  // Tools run as a synthetic admin here (no login in scripts).
  const ctx = await makeToolCtx(db, { user_id: 0, username: "test-script", display_name: "Test script", role: "admin", owner_id: null }, "2025-04-20");
  const names = new Set(cases.map((c) => c[0]));
  for (const t of TOOLS) if (!names.has(t.name)) console.log("UNTESTED TOOL", t.name);
  for (const [name, args] of cases) {
    const out = await runTool(name, args, ctx);
    const s = JSON.stringify(out);
    console.log(`\n## ${name} ${JSON.stringify(args)}\n${s.length > 600 ? s.slice(0, 600) + " …" : s}`);
  }
  console.log("\nproposals:", ctx.proposals.length, "tasks in DB:", (await db.query("SELECT COUNT(*)::int n FROM tasks"))[0]);
  process.exit(0);
})();
