import { handle, asOfParam } from "@/lib/api";
import { HttpError } from "@/lib/auth/users";
import { loadDataset } from "@/lib/data";
import { buildCtx, funnel, istDate, ownerBreakdown, pipeline, OPEN_STAGES } from "@/lib/metrics";

export const dynamic = "force-dynamic";

const STALLED_DAYS = 14;

/**
 * Personal dashboard data for one team owner, as of a date. Members always get their own;
 * admins may pass ?owner=T01 to open any member's view.
 */
export const GET = handle(async (db, me, req: Request) => {
  const ds = await loadDataset(db);
  const asOf = asOfParam(req, istDate(ds.event.history_end));
  const requested = new URL(req.url).searchParams.get("owner");
  const ownerId = me.role === "admin" ? requested ?? me.owner_id : me.owner_id;
  if (!ownerId) throw new HttpError(400, me.role === "admin" ? "Pick a team member to view." : "Your account isn't linked to a team owner yet. Ask an admin.");
  const owner = ds.owners.find((o) => o.owner_id === ownerId);
  if (!owner) throw new HttpError(404, `Unknown owner: ${ownerId}`);

  const c = buildCtx(ds, asOf);
  const deals = pipeline(c, { owner: ownerId }).deals;
  const open = deals.filter((d) => (OPEN_STAGES as readonly string[]).includes(d.stage));
  const confirmed = deals.filter((d) => d.stage === "partner_confirmed");
  const team = ownerBreakdown(c).sort((a, b) => b.confirmed - a.confirmed || b.confirmed_value_inr - a.confirmed_value_inr);
  const teamConfirmed = team.reduce((s, o) => s + o.confirmed, 0);
  const tasks = ds.tasks.filter((t) => t.owner_id === ownerId);
  const openTasks = tasks.filter((t) => t.status !== "done");
  const overdue = openTasks.filter((t) => t.due_date && t.due_date < asOf);
  const cashIn = confirmed.reduce((s, d) => s + d.cash_received_inr, 0);
  const confirmedValue = confirmed.reduce((s, d) => s + d.confirmed_value_inr, 0);

  const attention = [
    ...overdue.map((t) => ({ kind: "task" as const, severity: "high", text: `Task overdue since ${t.due_date}: ${t.title}`, ref: String(t.task_id) })),
    ...open.filter((d) => d.days_in_stage >= STALLED_DAYS).sort((a, b) => b.days_in_stage - a.days_in_stage)
      .map((d) => ({ kind: "deal" as const, severity: d.days_in_stage >= 30 ? "high" : "medium", text: `${d.brand_name} has been in ${d.stage.replace(/_/g, " ")} for ${d.days_in_stage} days`, ref: d.opportunity_id })),
    ...confirmed.filter((d) => d.confirmed_value_inr > d.cash_received_inr)
      .map((d) => ({ kind: "cash" as const, severity: "medium", text: `${d.brand_name}: ₹${(d.confirmed_value_inr - d.cash_received_inr).toLocaleString("en-IN")} confirmed but not logged as received`, ref: d.opportunity_id })),
  ];

  return {
    as_of: asOf,
    owner,
    viewing_as_admin: me.role === "admin",
    kpis: {
      confirmed: confirmed.length,
      confirmed_value_inr: confirmedValue,
      cash_received_inr: cashIn,
      cash_outstanding_inr: confirmedValue - cashIn,
      open_deals: open.length,
      open_pipeline_inr: open.reduce((s, d) => s + d.proposed_value_inr, 0),
      weighted_pipeline_inr: open.reduce((s, d) => s + d.weighted_value_inr, 0),
      win_rate_pct: deals.length ? Math.round((confirmed.length / deals.length) * 1000) / 10 : null,
      open_tasks: openTasks.length,
      overdue_tasks: overdue.length,
      share_of_team_confirmed_pct: teamConfirmed ? Math.round((confirmed.length / teamConfirmed) * 1000) / 10 : null,
      team_rank: team.findIndex((o) => o.owner_id === ownerId) + 1,
      team_size: team.length,
    },
    funnel: funnel(c, { owner: ownerId }),
    deals,
    tasks,
    team,
    attention,
    stalled_after_days: STALLED_DAYS,
  };
});
