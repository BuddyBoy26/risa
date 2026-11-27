/**
 * Copilot tools. The model NEVER computes metrics itself: every number comes from these functions,
 * which call the same metrics engine as the dashboard. Write tools only create *proposals*;
 * nothing is written until the user clicks Confirm in the UI.
 */
import type { Db } from "../db";
import { loadDataset, type Dataset } from "../data";
import {
  buildCtx, funnel, targets, pipeline, campaignTable, breakdown, trend, brandDetail, dataNotes,
  STAGE_WIN_PROB, TREND_METRICS, ALL_STAGES, istDate,
} from "../metrics";
import { RULE_TEXT } from "../rules";
import { validateAction, type ActionKind, checkActionAllowed } from "../actions";
import type { Me } from "../auth/users";

export interface Proposal { id: string; kind: ActionKind; payload: Record<string, unknown>; summary: string }

type Args = Record<string, unknown>;

/** Attached to every result that reports cash, so the model can't read ₹0 as "nothing was paid". */
const CASH_NOTE = "cash_collected_inr counts ONLY receipts logged in this app. The source dataset contains no payment/bank data, so ₹0 means 'no receipts logged yet', NOT 'sponsors have not paid'. Confirmed value is a committed amount, not cash. Say this when reporting cash.";
type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
interface ToolDef { name: string; description: string; parameters: Schema; run: (a: Args, ctx: ToolCtx) => Promise<unknown> }
export interface ToolCtx { db: Db; me: Me; ds: Dataset; asOf: string; proposals: Proposal[] }

const asOf = { type: "string", description: "Snapshot date YYYY-MM-DD (end of day IST). Omit to use the date selected in the app." };
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const d = (a: Args, c: ToolCtx) => (typeof a.as_of === "string" && dateRe.test(a.as_of) ? a.as_of : c.asOf);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function resolveCampaign(ds: Dataset, v: unknown) {
  const x = s(v);
  if (!x) return undefined;
  const c = ds.campaigns.find((k) => k.sponsor_campaign_id.toLowerCase() === x.toLowerCase() || k.campaign_name.toLowerCase() === x.toLowerCase());
  if (!c) throw new Error(`Unknown campaign "${x}". Valid: ${ds.campaigns.map((k) => `${k.sponsor_campaign_id}=${k.campaign_name}`).join(", ")}`);
  return c.sponsor_campaign_id;
}
function resolveOwner(ds: Dataset, v: unknown) {
  const x = s(v);
  if (!x) return undefined;
  const o = ds.owners.find((k) => k.owner_id.toLowerCase() === x.toLowerCase() || k.owner_name.toLowerCase() === x.toLowerCase() || k.owner_name.toLowerCase().split(" ")[0] === x.toLowerCase());
  if (!o) throw new Error(`Unknown owner "${x}". Valid: ${ds.owners.map((k) => `${k.owner_id}=${k.owner_name}`).join(", ")}`);
  return o.owner_id;
}

async function propose(c: ToolCtx, kind: ActionKind, payload: Args, summary: string) {
  const v = validateAction(kind, payload);
  if (!v.success) return { status: "invalid_proposal", errors: v.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const denied = await checkActionAllowed(c.db, c.me, kind, v.data as Args);
  if (denied) return { status: "not_permitted", reason: denied, note: "Tell the user they can't do this with their role, and suggest asking the owner or an admin (e.g. as a task for themselves)." };
  const p: Proposal = { id: `P${c.proposals.length + 1}-${Date.now().toString(36)}`, kind, payload: v.data as Args, summary };
  c.proposals.push(p);
  return { status: "awaiting_user_confirmation", proposal_id: p.id, summary, note: "Shown to the user with Confirm/Dismiss buttons. It is NOT saved yet. Do not say it was done." };
}

const SQL_FORBIDDEN = /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|vacuum|analyze|call|do|execute|prepare|listen|notify|set|reset|lock|comment|security|pg_sleep|pg_read|lo_)\b/i;

export const TOOLS: ToolDef[] = [
  {
    name: "get_overview",
    description: "Headline status as of a date: active target version, goals vs actuals (qualified brands, confirmed partnerships), gap, confirmed value, cash collected, days to event, and the projection (with its assumption).",
    parameters: { type: "object", properties: { as_of: asOf } },
    run: async (a, c) => ({ ...targets(buildCtx(c.ds, d(a, c))), cash_note: CASH_NOTE }),
  },
  {
    name: "get_funnel",
    description: "Sponsor funnel counts and stage-to-stage conversion %: researched -> reached -> replied -> meeting held -> qualified -> opportunity -> proposal -> confirmed, plus confirmed value and cash. Optional filters by campaign, owner or industry.",
    parameters: { type: "object", properties: { as_of: asOf, campaign: { type: "string", description: "Campaign id (SC01..) or exact name" }, owner: { type: "string", description: "Owner id (T01..) or name" }, industry: { type: "string" } } },
    run: async (a, c) => ({ cash_note: CASH_NOTE, as_of: d(a, c), filters: { campaign: s(a.campaign), owner: s(a.owner), industry: s(a.industry) }, ...funnel(buildCtx(c.ds, d(a, c)), { campaign: resolveCampaign(c.ds, a.campaign), owner: resolveOwner(c.ds, a.owner), industry: s(a.industry) }) }),
  },
  {
    name: "compare_campaigns",
    description: "Per sponsor-acquisition campaign: touches, brands reached/replied/meetings, qualified, opportunities, proposals, confirmed, lost, open pipeline, conversion rates, SIMULATED budget/spend/cost per confirmed, bottleneck stage, and scale/change/stop status with reason.",
    parameters: { type: "object", properties: { as_of: asOf } },
    run: async (a, c) => ({ as_of: d(a, c), campaigns: campaignTable(buildCtx(c.ds, d(a, c))) }),
  },
  {
    name: "get_pipeline",
    description: "List of opportunities (deals) with current stage, owner, campaign, proposed/confirmed/weighted value, days in stage, cash received; plus totals by stage. Filter by stage, owner, campaign, industry.",
    parameters: { type: "object", properties: { as_of: asOf, stage: { type: "string", enum: [...ALL_STAGES] }, owner: { type: "string" }, campaign: { type: "string" }, industry: { type: "string" } } },
    run: async (a, c) => ({ as_of: d(a, c), ...pipeline(buildCtx(c.ds, d(a, c)), { stage: s(a.stage), owner: resolveOwner(c.ds, a.owner), campaign: resolveCampaign(c.ds, a.campaign), industry: s(a.industry) }) }),
  },
  {
    name: "get_breakdown",
    description: "Breakdown by team owner (brands owned, deals, confirmed, open pipeline, open/overdue tasks) or by industry (funnel counts, reply rate, confirmed value).",
    parameters: { type: "object", properties: { as_of: asOf, by: { type: "string", enum: ["owner", "industry"] } }, required: ["by"] },
    run: async (a, c) => ({ as_of: d(a, c), by: a.by, rows: breakdown(buildCtx(c.ds, d(a, c)), a.by === "industry" ? "industry" : "owner") }),
  },
  {
    name: "get_trend",
    description: "Time series of a metric between two dates (cumulative state at each point, with the goal line where one exists). Use to explain trends or what changed.",
    parameters: { type: "object", properties: { metric: { type: "string", enum: [...TREND_METRICS] }, from: { type: "string" }, to: { type: "string" }, step_days: { type: "integer", description: "Default 7" }, campaign: { type: "string" } }, required: ["metric"] },
    run: async (a, c) => {
      const from = s(a.from) ?? istDate(c.ds.event.history_start), to = s(a.to) ?? c.asOf;
      const step = Math.max(1, Math.min(31, Number(a.step_days ?? 7) || 7));
      return { metric: a.metric, from, to, points: trend(c.ds, String(a.metric), from, to, step, { campaign: resolveCampaign(c.ds, a.campaign) }) };
    },
  },
  {
    name: "compare_dates",
    description: "What changed between two dates: funnel counts, targets and per-campaign confirmed/opportunities at both dates with deltas.",
    parameters: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
    run: async (a, c) => {
      const A = buildCtx(c.ds, String(a.from)), B = buildCtx(c.ds, String(a.to));
      const fa = funnel(A), fb = funnel(B);
      const ca = campaignTable(A), cb = campaignTable(B);
      return {
        from: a.from, to: a.to,
        funnel: fb.stages.map((st, i) => ({ stage: st.key, from: fa.stages[i].count, to: st.count, delta: st.count - fa.stages[i].count })),
        confirmed_value_inr: { from: fa.confirmed_value_inr, to: fb.confirmed_value_inr, delta: fb.confirmed_value_inr - fa.confirmed_value_inr },
        active_target: { from: targets(A).active_target?.target_version ?? null, to: targets(B).active_target?.target_version ?? null },
        campaigns: cb.map((x, i) => ({ campaign: x.campaign_name, confirmed: `${ca[i].confirmed} -> ${x.confirmed}`, opportunities: `${ca[i].opportunities} -> ${x.opportunities}`, status: `${ca[i].status} -> ${x.status}` })),
      };
    },
  },
  {
    name: "get_brand",
    description: "Everything about one sponsor brand: contacts, interaction timeline, qualification history, opportunities with stage history, activations, linked tasks.",
    parameters: { type: "object", properties: { query: { type: "string", description: "Brand name or brand_id (A001..)" }, as_of: asOf }, required: ["query"] },
    run: async (a, c) => brandDetail(buildCtx(c.ds, d(a, c)), String(a.query ?? "")),
  },
  {
    name: "list_tasks",
    description: "Tasks in the management tool (id, title, owner, due date, status, priority, linked campaign/deal/brand, origin). Optional filters.",
    parameters: { type: "object", properties: { status: { type: "string", enum: ["todo", "in_progress", "blocked", "done", "open"] }, owner: { type: "string" } } },
    run: async (a, c) => {
      const owner = resolveOwner(c.ds, a.owner);
      const st = s(a.status);
      const rows = c.ds.tasks.filter((t) => (!owner || t.owner_id === owner) && (!st || (st === "open" ? t.status !== "done" : t.status === st)));
      return { selected_date: c.asOf, tasks: rows.map((t) => ({ ...t, overdue_as_of_selected_date: t.status !== "done" && !!t.due_date && t.due_date < c.asOf })) };
    },
  },
  {
    name: "list_cash_and_decisions",
    description: "Cash receipts logged in the app (actual money received) and the decision log (scale/change/stop decisions).",
    parameters: { type: "object", properties: {} },
    run: async (_a, c) => ({ cash_receipts: c.ds.cash, decisions: c.ds.decisions, note: c.ds.cash.length ? undefined : "No cash receipts have been logged. The source dataset has no bank-receipt data." }),
  },
  {
    name: "get_definitions_and_rules",
    description: "Metric definitions, scale/change/stop thresholds, projection assumptions, simulated budget basis, known data gaps and duplicates removed. Use when asked how something is calculated or whether the data can support a question.",
    parameters: { type: "object", properties: {} },
    run: async (_a, c) => ({
      funnel_definitions: funnel(buildCtx(c.ds, c.asOf)).stages.map((x) => ({ stage: x.key, definition: x.definition })),
      decision_rules: RULE_TEXT,
      stage_win_probability_assumption: STAGE_WIN_PROB,
      budgets: c.ds.budgets,
      ...dataNotes(c.ds),
    }),
  },
  {
    name: "run_readonly_sql",
    description:
      "Fallback for questions no other tool answers. ONE read-only Postgres SELECT (max 200 rows). Tables: brands, contacts, campaigns, owners, targets, event, opportunities, activations, tasks, cash_receipts, decisions, campaign_budgets; " +
      "USE de-duplicated views v_interactions, v_qualification_history, v_opportunity_history (never the raw interactions/qualification_history/opportunity_history tables). " +
      "Timestamps are ISO text with +05:30; cast with ::timestamptz. For history tables pick the latest version per id at or before the date (DISTINCT ON ... ORDER BY effective_at DESC, row_id DESC).",
    parameters: { type: "object", properties: { query: { type: "string" }, purpose: { type: "string" } }, required: ["query"] },
    run: async (a, c) => {
      const q = String(a.query ?? "").trim().replace(/;\s*$/, "");
      if (!/^(select|with)\b/i.test(q) || q.includes(";") || SQL_FORBIDDEN.test(q)) return { error: "Only a single read-only SELECT is allowed." };
      const rows = await c.db.readOnly(`SELECT * FROM (${q}) AS q LIMIT 200`);
      return { row_count: rows.length, truncated_at_200: rows.length === 200, rows };
    },
  },
  {
    name: "calculate",
    description: "Exact arithmetic for derived numbers (what-if scenarios, ratios, required run-rates). Expression with numbers, + - * / ( ). Always use this instead of doing math in your head.",
    parameters: { type: "object", properties: { expression: { type: "string" }, label: { type: "string" } }, required: ["expression"] },
    run: async (a) => {
      const e = String(a.expression ?? "").replace(/_/g, "");
      if (!/^[\d\s+\-*/().]+$/.test(e)) return { error: "Only numbers, + - * / and parentheses are allowed." };
      const v = Function(`"use strict"; return (${e});`)() as number;
      return { label: a.label, expression: e, result: Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null };
    },
  },
  // ---------- write proposals (require user confirmation) ----------
  {
    name: "propose_create_task",
    description: "Propose a new task in the tracker. The user must confirm before it is saved.",
    parameters: { type: "object", properties: {
      title: { type: "string" }, description: { type: "string" }, owner: { type: "string", description: "Owner id or name" },
      due_date: { type: "string", description: "YYYY-MM-DD" }, priority: { type: "string", enum: ["high", "medium", "low"] },
      linked_type: { type: "string", enum: ["campaign", "opportunity", "brand"] }, linked_id: { type: "string", description: "SC.., O.. or A.. id" },
    }, required: ["title"] },
    run: async (a, c) => {
      const owner_id = resolveOwner(c.ds, a.owner) ?? null;
      let linked_id = s(a.linked_id) ?? null;
      if (a.linked_type === "campaign" && linked_id) linked_id = resolveCampaign(c.ds, linked_id) ?? null;
      const payload = { title: a.title, description: s(a.description) ?? null, owner_id, due_date: s(a.due_date) ?? null, priority: s(a.priority) ?? "medium", status: "todo", linked_type: s(a.linked_type) ?? null, linked_id };
      return propose(c, "create_task", payload, `Create task "${a.title}"${owner_id ? ` for ${c.ds.owners.find((o) => o.owner_id === owner_id)?.owner_name}` : ""}${payload.due_date ? `, due ${payload.due_date}` : ""}`);
    },
  },
  {
    name: "propose_update_task",
    description: "Propose changing an existing task (status, owner, due date, priority, title). Requires user confirmation.",
    parameters: { type: "object", properties: { task_id: { type: "integer" }, status: { type: "string", enum: ["todo", "in_progress", "blocked", "done"] }, owner: { type: "string" }, due_date: { type: "string" }, priority: { type: "string", enum: ["high", "medium", "low"] }, title: { type: "string" } }, required: ["task_id"] },
    run: async (a, c) => {
      const t = c.ds.tasks.find((x) => x.task_id === Number(a.task_id));
      if (!t) return { error: `Task ${a.task_id} not found` };
      const payload: Args = { task_id: t.task_id };
      for (const k of ["status", "due_date", "priority", "title"]) if (s(a[k])) payload[k] = s(a[k]);
      if (s(a.owner)) payload.owner_id = resolveOwner(c.ds, a.owner);
      return propose(c, "update_task", payload, `Update task #${t.task_id} "${t.title}": ${Object.entries(payload).filter(([k]) => k !== "task_id").map(([k, v]) => `${k} -> ${v}`).join(", ")}`);
    },
  },
  {
    name: "propose_stage_change",
    description: "Propose moving an opportunity to a new stage (adds a new history version effective at end of effective_date). Requires user confirmation.",
    parameters: { type: "object", properties: { opportunity_id: { type: "string" }, stage: { type: "string", enum: [...ALL_STAGES] }, confirmed_value_inr: { type: "integer" }, proposed_value_inr: { type: "integer" }, effective_date: { type: "string", description: "YYYY-MM-DD; default selected date" }, note: { type: "string" } }, required: ["opportunity_id", "stage"] },
    run: async (a, c) => {
      const o = c.ds.opportunities.find((x) => x.opportunity_id === s(a.opportunity_id));
      if (!o) return { error: `Opportunity ${a.opportunity_id} not found` };
      const payload = { opportunity_id: o.opportunity_id, stage: a.stage, effective_date: s(a.effective_date) ?? c.asOf, confirmed_value_inr: a.confirmed_value_inr ?? null, proposed_value_inr: a.proposed_value_inr ?? null, note: s(a.note) ?? null };
      return propose(c, "change_stage", payload, `Move ${o.brand_name} (${o.opportunity_id}) to ${a.stage} effective ${payload.effective_date}`);
    },
  },
  {
    name: "propose_cash_receipt",
    description: "Propose logging cash actually received against an opportunity. Requires user confirmation.",
    parameters: { type: "object", properties: { opportunity_id: { type: "string" }, amount_inr: { type: "integer" }, received_on: { type: "string" }, note: { type: "string" } }, required: ["opportunity_id", "amount_inr", "received_on"] },
    run: async (a, c) => {
      const o = c.ds.opportunities.find((x) => x.opportunity_id === s(a.opportunity_id));
      if (!o) return { error: `Opportunity ${a.opportunity_id} not found` };
      return propose(c, "log_cash", { opportunity_id: o.opportunity_id, amount_inr: Number(a.amount_inr), received_on: a.received_on, note: s(a.note) ?? null }, `Log ₹${Number(a.amount_inr).toLocaleString("en-IN")} received from ${o.brand_name} on ${a.received_on}`);
    },
  },
  {
    name: "propose_decision",
    description: "Propose recording a scale/change/stop/hold decision for a campaign in the decision log, with rationale and evidence. Requires user confirmation.",
    parameters: { type: "object", properties: { campaign: { type: "string" }, decision: { type: "string", enum: ["scale", "change", "stop", "hold"] }, rationale: { type: "string" }, evidence: { type: "string" } }, required: ["decision", "rationale"] },
    run: async (a, c) => {
      const id = resolveCampaign(c.ds, a.campaign) ?? null;
      return propose(c, "log_decision", { sponsor_campaign_id: id, decision: a.decision, rationale: a.rationale, evidence: s(a.evidence) ?? null, decided_on: c.asOf }, `Record decision: ${String(a.decision).toUpperCase()} ${id ? c.ds.campaigns.find((x) => x.sponsor_campaign_id === id)?.campaign_name : "(no campaign)"}`);
    },
  },
];

export async function makeToolCtx(db: Db, me: Me, asOfDate: string): Promise<ToolCtx> {
  return { db, me, ds: await loadDataset(db), asOf: asOfDate, proposals: [] };
}

/** Tools offered to the model for this user: members don't get the admin-only decision log. */
export function toolsFor(me: Me) {
  return me.role === "admin" ? TOOLS : TOOLS.filter((t) => t.name !== "propose_decision");
}

export async function runTool(name: string, args: Args, ctx: ToolCtx) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { error: `Unknown tool ${name}` };
  try {
    return await t.run(args ?? {}, ctx);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
