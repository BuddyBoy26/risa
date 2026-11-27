import { readFileSync } from "node:fs";
import path from "node:path";
import type { Db } from "./db";
import { schemaStatements } from "./db";
import { seedUsersIfEmpty } from "./auth/users";

type Rec = Record<string, unknown>;

function load(name: string): Rec[] {
  return JSON.parse(readFileSync(path.join(process.cwd(), "data", "seed", `${name}.json`), "utf8"));
}

/** Reset restores the dataset and app data but keeps login accounts (app_users). */
/** Multi-row INSERT in chunks; only the listed columns are taken from each record. */
async function insertRows(db: Db, table: string, cols: string[], rows: Rec[], map: Record<string, string> = {}) {
  const chunk = 400;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const values = part.map((r) => {
      const ph = cols.map((c) => {
        params.push(r[map[c] ?? c] ?? null);
        return `$${params.length}`;
      });
      return `(${ph.join(",")})`;
    });
    await db.query(`INSERT INTO ${table} (${cols.join(",")}) VALUES ${values.join(",")}`, params);
  }
}

const now = () => new Date().toISOString();

/** SIMULATED budgets: the source dataset contains no spend. Clearly labelled as assumptions in the UI. */
export const DEFAULT_BUDGETS: { id: string; budget: number; basis: string }[] = [
  { id: "SC01", budget: 40000, basis: "Email tooling + 0.5 FTE researcher time (assumption)" },
  { id: "SC02", budget: 25000, basis: "Alumni/partner meetups and hospitality (assumption)" },
  { id: "SC03", budget: 60000, basis: "LinkedIn Sales Navigator seats + InMail credits (assumption)" },
  { id: "SC04", budget: 20000, basis: "Partner landing page + promotion (assumption)" },
  { id: "SC05", budget: 45000, basis: "Creator referral fees / gifting (assumption)" },
  { id: "SC06", budget: 10000, basis: "Email re-engagement sequences (assumption)" },
];

const SEED_TASKS = [
  { title: "Ask 5 confirmed partners for warm intros to peer brands", owner_id: "T01", due: "2025-03-25", pri: "high", lt: "campaign", lid: "SC02" },
  { title: "Rewrite cold email sequence: lead with student-reach data", owner_id: "T02", due: "2025-03-22", pri: "medium", lt: "campaign", lid: "SC01" },
  { title: "Brief 3 new creators for referral program wave 2", owner_id: "T05", due: "2025-03-28", pri: "high", lt: "campaign", lid: "SC05" },
  { title: "Add partner form link to all festival social posts", owner_id: "T02", due: "2025-03-20", pri: "medium", lt: "campaign", lid: "SC04" },
  { title: "Send invoices to all confirmed partners", owner_id: "T03", due: "2025-03-31", pri: "high", lt: null, lid: null },
];

export async function seedIfEmpty(db: Db) {
  for (const s of schemaStatements()) await db.query(s);
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM brands");
  if (Number(n) === 0) await seedAll(db);
  await seedUsersIfEmpty(db); // after owners exist; accounts are never touched by Reset
}

export async function resetAll(db: Db) {
  for (const s of schemaStatements()) await db.query(s);
  await db.query(
    `TRUNCATE event, targets, owners, brands, contacts, campaigns, interactions, qualification_history,
     opportunities, opportunity_history, activations, campaign_budgets, tasks, cash_receipts, decisions RESTART IDENTITY`,
  );
  await seedAll(db);
}

async function seedAll(db: Db) {
  await insertRows(db, "event", ["event_name", "history_start", "history_end", "event_starts_at", "event_ends_at", "timezone", "currency", "fictional"], load("event"));
  await insertRows(db, "targets", ["target_version", "effective_at", "qualified_brands_goal", "confirmed_partnerships_goal"], load("targets"));

  const brands = load("brands");
  const hist = load("opportunity_history");
  const camps = load("campaigns");
  const owners = new Map<string, string>();
  for (const r of [...brands, ...hist, ...camps]) if (r.owner_id) owners.set(String(r.owner_id), String(r.owner_name));
  await insertRows(db, "owners", ["owner_id", "owner_name"], [...owners].map(([owner_id, owner_name]) => ({ owner_id, owner_name })));

  await insertRows(db, "brands", ["brand_id", "brand_name", "industry", "owner_id", "owner_name", "created_at"], brands);
  await insertRows(db, "contacts", ["contact_id", "contact_name", "job_title", "brand_id", "brand_name", "created_at"], load("contacts"));
  await insertRows(db, "campaigns", ["sponsor_campaign_id", "campaign_name", "channel", "objective", "audience", "owner_id", "owner_name", "planned_start_at", "planned_end_at", "created_at"], camps);
  await insertRows(db, "interactions", ["interaction_id", "attempt_id", "origin_interaction_id", "brand_id", "brand_name", "contact_id", "contact_name", "sponsor_campaign_id", "campaign_name", "channel", "event_type", "outcome", "summary", "occurred_at", "owner_id"], load("interactions"));
  await insertRows(db, "qualification_history", ["history_id", "brand_id", "brand_name", "qualification_status", "reason", "sponsor_campaign_id", "source_campaign_name", "effective_at"], load("qualification"));
  await insertRows(db, "opportunities", ["opportunity_id", "opportunity_name", "brand_id", "brand_name", "primary_contact_id", "primary_contact_name", "sponsor_campaign_id", "originating_campaign_name", "support_type", "created_at"], load("opportunities"));
  await insertRows(db, "opportunity_history", ["history_id", "opportunity_id", "opportunity_name", "brand_id", "brand_name", "stage", "proposed_value_inr", "confirmed_value_inr", "owner_id", "owner_name", "effective_at"], hist);
  await insertRows(db, "activations", ["activation_id", "brand_id", "brand_name", "opportunity_id", "opportunity_name", "attendee_campaign_id", "attendee_campaign_name", "activation_note", "linked_at"], load("activations"));

  const t = now();
  await insertRows(db, "campaign_budgets", ["sponsor_campaign_id", "budget_inr", "cost_basis", "source", "updated_at"],
    DEFAULT_BUDGETS.map((b) => ({ sponsor_campaign_id: b.id, budget_inr: b.budget, cost_basis: b.basis, source: "simulated", updated_at: t })));
  await insertRows(db, "tasks", ["title", "owner_id", "due_date", "status", "priority", "linked_type", "linked_id", "origin", "created_at", "updated_at"],
    SEED_TASKS.map((s) => ({ title: s.title, owner_id: s.owner_id, due_date: s.due, status: "todo", priority: s.pri, linked_type: s.lt, linked_id: s.lid, origin: "seed", created_at: t, updated_at: t })));
}
