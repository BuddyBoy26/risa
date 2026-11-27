/**
 * Every write in the app goes through these functions — used by the UI routes AND by the Copilot
 * (after the user confirms a proposed action). Inputs are validated with zod, and every function checks
 * the signed-in user's permissions (members: own deals/tasks only; admins: everything).
 */
import { z } from "zod";
import type { Db } from "./db";
import { ALL_STAGES } from "./metrics";
import { type Me, HttpError, isAdmin, requireAdmin, requireDealAccess, requireTaskAccess, requireTaskOwnerAllowed } from "./auth/users";

const nowIso = () => new Date().toISOString();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

export const TaskInput = z.object({
  title: z.string().min(3).max(200),
  description: z.string().max(2000).nullish(),
  owner_id: z.string().nullish(),
  due_date: dateStr.nullish(),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).default("todo"),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  linked_type: z.enum(["campaign", "opportunity", "brand"]).nullish(),
  linked_id: z.string().nullish(),
});
export const TaskPatch = TaskInput.partial();

export const StageChangeInput = z.object({
  opportunity_id: z.string(),
  stage: z.enum(ALL_STAGES),
  proposed_value_inr: z.number().int().nonnegative().nullish(),
  confirmed_value_inr: z.number().int().nonnegative().nullish(),
  effective_date: dateStr,
  note: z.string().max(500).nullish(),
});

export const CashInput = z.object({
  opportunity_id: z.string(),
  amount_inr: z.number().int().positive(),
  received_on: dateStr,
  note: z.string().max(500).nullish(),
});

export const DecisionInput = z.object({
  sponsor_campaign_id: z.string().nullish(),
  decision: z.enum(["scale", "change", "stop", "hold"]),
  rationale: z.string().max(2000).nullish(),
  evidence: z.string().max(2000).nullish(),
  decided_on: dateStr,
});

export const BudgetInput = z.object({ sponsor_campaign_id: z.string(), budget_inr: z.number().int().nonnegative() });

async function assertExists(db: Db, table: string, col: string, id: string | null | undefined, label: string) {
  if (!id) return;
  const r = await db.query(`SELECT 1 FROM ${table} WHERE ${col} = $1`, [id]);
  if (!r.length) throw new Error(`Unknown ${label}: ${id}`);
}

async function checkLink(db: Db, t: { owner_id?: string | null; linked_type?: string | null; linked_id?: string | null }) {
  await assertExists(db, "owners", "owner_id", t.owner_id, "owner");
  if (t.linked_type && t.linked_id) {
    const map = { campaign: ["campaigns", "sponsor_campaign_id"], opportunity: ["opportunities", "opportunity_id"], brand: ["brands", "brand_id"] } as const;
    const [tbl, col] = map[t.linked_type as keyof typeof map];
    await assertExists(db, tbl, col, t.linked_id, t.linked_type);
  }
}

export async function createTask(db: Db, me: Me, raw: unknown, origin: "manual" | "copilot" = "manual") {
  const t = TaskInput.parse(raw);
  if (!isAdmin(me) && !t.owner_id) t.owner_id = me.owner_id; // members' tasks default to themselves
  requireTaskOwnerAllowed(me, t.owner_id);
  await checkLink(db, t);
  const now = nowIso();
  const [row] = await db.query(
    `INSERT INTO tasks (title, description, owner_id, due_date, status, priority, linked_type, linked_id, origin, created_at, updated_at, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11) RETURNING *`,
    [t.title, t.description ?? null, t.owner_id ?? null, t.due_date ?? null, t.status, t.priority, t.linked_type ?? null, t.linked_id ?? null, origin, now, me.username],
  );
  return row;
}

export async function updateTask(db: Db, me: Me, id: number, raw: unknown) {
  const p = TaskPatch.parse(raw);
  await requireTaskAccess(db, me, id);
  if (p.owner_id !== undefined) requireTaskOwnerAllowed(me, p.owner_id);
  await checkLink(db, p);
  const keys = Object.keys(p) as (keyof typeof p)[];
  if (!keys.length) throw new Error("Nothing to update");
  const sets = keys.map((k, i) => `${k} = $${i + 1}`);
  const params = keys.map((k) => p[k] ?? null);
  const [row] = await db.query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = $${keys.length + 1} WHERE task_id = $${keys.length + 2} RETURNING *`, [...params, nowIso(), id]);
  if (!row) throw new Error(`Task ${id} not found`);
  return row;
}

export async function deleteTask(db: Db, me: Me, id: number) {
  await requireTaskAccess(db, me, id);
  await db.query("DELETE FROM tasks WHERE task_id = $1", [id]);
}

/**
 * Appends a new full-state version to opportunity_history (never overwrites), effective at the END of
 * the chosen date in IST. Earlier snapshots are unchanged; later source versions (if any) still win after their date.
 */
export async function changeStage(db: Db, me: Me, raw: unknown) {
  const s = StageChangeInput.parse(raw);
  await requireDealAccess(db, me, s.opportunity_id);
  const [prev] = await db.query<{ opportunity_name: string; brand_id: string; brand_name: string; owner_id: string; owner_name: string; proposed_value_inr: number; confirmed_value_inr: number; stage: string }>(
    `SELECT * FROM opportunity_history WHERE opportunity_id = $1 AND effective_at <= $2 ORDER BY effective_at DESC, row_id DESC LIMIT 1`,
    [s.opportunity_id, `${s.effective_date}T23:59:59+05:30`],
  );
  if (!prev) throw new Error(`Opportunity ${s.opportunity_id} has no history on or before ${s.effective_date}`);
  const proposed = s.proposed_value_inr ?? Number(prev.proposed_value_inr ?? 0);
  const confirmed = s.stage === "partner_confirmed" ? s.confirmed_value_inr ?? (Number(prev.confirmed_value_inr) || proposed) : 0;
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM opportunity_history WHERE source = 'app'");
  const [row] = await db.query(
    `INSERT INTO opportunity_history (history_id, opportunity_id, opportunity_name, brand_id, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_id, owner_name, effective_at, source, note, changed_by, changed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'app',$12,$13,$14) RETURNING *`,
    [`APP${String(Number(n) + 1).padStart(4, "0")}-${Date.now().toString(36)}`, s.opportunity_id, prev.opportunity_name, prev.brand_id, prev.brand_name, s.stage, proposed, confirmed, prev.owner_id, prev.owner_name, `${s.effective_date}T23:59:59+05:30`, s.note ?? null, me.username, nowIso()],
  );
  return { previous_stage: prev.stage, new_version: row };
}

export async function logCash(db: Db, me: Me, raw: unknown) {
  const c = CashInput.parse(raw);
  await assertExists(db, "opportunities", "opportunity_id", c.opportunity_id, "opportunity");
  await requireDealAccess(db, me, c.opportunity_id);
  const [row] = await db.query(`INSERT INTO cash_receipts (opportunity_id, amount_inr, received_on, note, created_at, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [c.opportunity_id, c.amount_inr, c.received_on, c.note ?? null, nowIso(), me.username]);
  return row;
}

export async function deleteCash(db: Db, me: Me, id: number) {
  const [r] = await db.query<{ opportunity_id: string }>("SELECT opportunity_id FROM cash_receipts WHERE receipt_id = $1", [id]);
  if (!r) throw new HttpError(404, `Receipt ${id} not found`);
  await requireDealAccess(db, me, r.opportunity_id);
  await db.query("DELETE FROM cash_receipts WHERE receipt_id = $1", [id]);
}

export async function logDecision(db: Db, me: Me, raw: unknown, origin: "manual" | "copilot" = "manual") {
  requireAdmin(me, "Recording campaign decisions");
  const d = DecisionInput.parse(raw);
  await assertExists(db, "campaigns", "sponsor_campaign_id", d.sponsor_campaign_id, "campaign");
  const [row] = await db.query(`INSERT INTO decisions (sponsor_campaign_id, decision, rationale, evidence, decided_on, origin, created_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [d.sponsor_campaign_id ?? null, d.decision, d.rationale ?? null, d.evidence ?? null, d.decided_on, origin, nowIso(), me.username]);
  return row;
}

export async function setBudget(db: Db, me: Me, raw: unknown) {
  requireAdmin(me, "Editing budgets");
  const b = BudgetInput.parse(raw);
  await assertExists(db, "campaigns", "sponsor_campaign_id", b.sponsor_campaign_id, "campaign");
  await db.query(`UPDATE campaign_budgets SET budget_inr = $1, source = 'user_edited', updated_at = $2 WHERE sponsor_campaign_id = $3`, [b.budget_inr, nowIso(), b.sponsor_campaign_id]);
  return b;
}

/** Copilot write proposals -> executed only after the user clicks Confirm in the UI. */
export const ACTION_KINDS = ["create_task", "update_task", "change_stage", "log_cash", "log_decision"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export async function executeAction(db: Db, me: Me, kind: ActionKind, payload: Record<string, unknown>) {
  switch (kind) {
    case "create_task": return createTask(db, me, payload, "copilot");
    case "update_task": {
      const { task_id, ...rest } = payload;
      return updateTask(db, me, Number(task_id), rest);
    }
    case "change_stage": return changeStage(db, me, payload);
    case "log_cash": return logCash(db, me, payload);
    case "log_decision": return logDecision(db, me, payload, "copilot");
  }
}

/** Permission check without writing, so the Copilot never proposes something the user isn't allowed to confirm. */
export async function checkActionAllowed(db: Db, me: Me, kind: ActionKind, payload: Record<string, unknown>): Promise<string | null> {
  try {
    if (kind === "log_decision") requireAdmin(me, "Recording campaign decisions");
    if (kind === "create_task") requireTaskOwnerAllowed(me, (payload.owner_id as string | null) ?? (isAdmin(me) ? null : me.owner_id));
    if (kind === "update_task") {
      await requireTaskAccess(db, me, Number(payload.task_id));
      if (payload.owner_id !== undefined) requireTaskOwnerAllowed(me, payload.owner_id as string | null);
    }
    if (kind === "change_stage" || kind === "log_cash") await requireDealAccess(db, me, String(payload.opportunity_id));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Validates a proposal without writing, so the Copilot can't propose something that would fail. */
export function validateAction(kind: ActionKind, payload: Record<string, unknown>) {
  const schema = { create_task: TaskInput, update_task: TaskPatch.extend({ task_id: z.number().int() }), change_stage: StageChangeInput, log_cash: CashInput, log_decision: DecisionInput }[kind];
  return schema.safeParse(payload);
}
