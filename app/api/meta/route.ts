import { handle } from "@/lib/api";
import { loadDataset } from "@/lib/data";
import { RULE_TEXT, RULES } from "@/lib/rules";
import { STAGE_WIN_PROB, istDate } from "@/lib/metrics";
export const dynamic = "force-dynamic";
export const GET = handle(async (db, me) => {
  const ds = await loadDataset(db);
  return {
    user: me,
    db: db.kind,
    copilot_enabled: Boolean(process.env.GEMINI_API_KEY),
    event: ds.event,
    history_start: istDate(ds.event.history_start),
    history_end: istDate(ds.event.history_end),
    owners: ds.owners,
    campaigns: ds.campaigns.map((c) => ({ id: c.sponsor_campaign_id, name: c.campaign_name, channel: c.channel, owner_name: c.owner_name, objective: c.objective, audience: c.audience })),
    budgets: ds.budgets,
    opportunities: ds.opportunities.map((o) => ({ id: o.opportunity_id, brand_name: o.brand_name, brand_id: o.brand_id })),
    rules: RULES, rule_text: RULE_TEXT, stage_win_prob: STAGE_WIN_PROB,
  };
});
