import type { Db } from "./db";

export interface EventRow { event_name: string; history_start: string; history_end: string; event_starts_at: string; event_ends_at: string; timezone: string; currency: string }
export interface TargetRow { target_version: string; effective_at: string; qualified_brands_goal: number; confirmed_partnerships_goal: number }
export interface Owner { owner_id: string; owner_name: string }
export interface Brand { brand_id: string; brand_name: string; industry: string; owner_id: string; owner_name: string; created_at: string }
export interface Contact { contact_id: string; contact_name: string; job_title: string; brand_id: string; created_at: string }
export interface Campaign { sponsor_campaign_id: string; campaign_name: string; channel: string; objective: string; audience: string; owner_id: string; owner_name: string; planned_start_at: string; planned_end_at: string }
export interface Interaction { row_id: number; interaction_id: string; attempt_id: string; origin_interaction_id: string | null; brand_id: string; contact_id: string; sponsor_campaign_id: string; channel: string; event_type: string; outcome: string; summary: string; occurred_at: string; owner_id: string }
export interface QualRow { row_id: number; history_id: string; brand_id: string; qualification_status: string; reason: string; sponsor_campaign_id: string; effective_at: string }
export interface Opportunity { opportunity_id: string; opportunity_name: string; brand_id: string; brand_name: string; primary_contact_name: string; sponsor_campaign_id: string; support_type: string; created_at: string }
export interface OppHistRow { row_id: number; history_id: string; opportunity_id: string; stage: string; proposed_value_inr: number | null; confirmed_value_inr: number | null; owner_id: string; owner_name: string; effective_at: string; source: string; note: string | null }
export interface Activation { activation_id: string; brand_id: string; brand_name: string; opportunity_id: string; attendee_campaign_name: string; activation_note: string; linked_at: string }
export interface Budget { sponsor_campaign_id: string; budget_inr: number; cost_basis: string; source: string }
export interface Task { task_id: number; title: string; description: string | null; owner_id: string | null; due_date: string | null; status: string; priority: string; linked_type: string | null; linked_id: string | null; origin: string; created_at: string; updated_at: string }
export interface CashReceipt { receipt_id: number; opportunity_id: string; amount_inr: number; received_on: string; note: string | null; created_at: string }
export interface Decision { decision_id: number; sponsor_campaign_id: string | null; decision: string; rationale: string | null; evidence: string | null; decided_on: string; origin: string; created_at: string }

export interface Dataset {
  event: EventRow;
  targets: TargetRow[];
  owners: Owner[];
  brands: Brand[];
  contacts: Contact[];
  campaigns: Campaign[];
  interactions: Interaction[];
  qualification: QualRow[];
  opportunities: Opportunity[];
  oppHistory: OppHistRow[];
  activations: Activation[];
  budgets: Budget[];
  tasks: Task[];
  cash: CashReceipt[];
  decisions: Decision[];
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => {
    for (const k of keys) if (r[k] != null) (r as Record<keyof T, unknown>)[k] = Number(r[k]);
    return r;
  });

/** Loads every table. The dataset is small (~2.5k rows), so metrics run in memory on each request. */
export async function loadDataset(db: Db): Promise<Dataset> {
  const q = <T,>(sql: string) => db.query<T>(sql);
  const [event, targets, owners, brands, contacts, campaigns, interactions, qualification, opportunities, oppHistory, activations, budgets, tasks, cash, decisions] =
    await Promise.all([
      q<EventRow>("SELECT * FROM event"),
      q<TargetRow>("SELECT * FROM targets ORDER BY effective_at"),
      q<Owner>("SELECT * FROM owners ORDER BY owner_id"),
      q<Brand>("SELECT * FROM brands ORDER BY brand_id"),
      q<Contact>("SELECT * FROM contacts"),
      q<Campaign>("SELECT * FROM campaigns ORDER BY sponsor_campaign_id"),
      q<Interaction>("SELECT * FROM interactions ORDER BY row_id"),
      q<QualRow>("SELECT * FROM qualification_history ORDER BY row_id"),
      q<Opportunity>("SELECT * FROM opportunities ORDER BY opportunity_id"),
      q<OppHistRow>("SELECT * FROM opportunity_history ORDER BY row_id"),
      q<Activation>("SELECT * FROM activations"),
      q<Budget>("SELECT * FROM campaign_budgets ORDER BY sponsor_campaign_id"),
      q<Task>("SELECT * FROM tasks ORDER BY task_id"),
      q<CashReceipt>("SELECT * FROM cash_receipts ORDER BY receipt_id"),
      q<Decision>("SELECT * FROM decisions ORDER BY decision_id"),
    ]);
  return {
    event: event[0],
    targets: num(targets, ["qualified_brands_goal", "confirmed_partnerships_goal"]),
    owners, brands, contacts, campaigns,
    interactions: num(interactions, ["row_id"]),
    qualification: num(qualification, ["row_id"]),
    opportunities,
    oppHistory: num(oppHistory, ["row_id", "proposed_value_inr", "confirmed_value_inr"]),
    activations,
    budgets: num(budgets, ["budget_inr"]),
    tasks: num(tasks, ["task_id"]),
    cash: num(cash, ["receipt_id", "amount_inr"]),
    decisions: num(decisions, ["decision_id"]),
  };
}
