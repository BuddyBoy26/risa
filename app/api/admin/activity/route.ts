import { handle } from "@/lib/api";
export const dynamic = "force-dynamic";
/** Recent changes made in the app (not the source dataset), newest first, with who made them. */
export const GET = handle(async (db) => db.query(`
  SELECT * FROM (
    SELECT created_at AS at, created_by AS actor, 'task' AS kind, '#' || task_id || ' ' || title AS what, origin AS detail FROM tasks WHERE origin <> 'seed'
    UNION ALL
    SELECT changed_at, changed_by, 'stage', brand_name || ' -> ' || stage, 'effective ' || substr(effective_at, 1, 10) FROM opportunity_history WHERE source = 'app'
    UNION ALL
    SELECT r.created_at, r.created_by, 'cash', o.brand_name || ' ₹' || r.amount_inr, 'received ' || r.received_on FROM cash_receipts r LEFT JOIN opportunities o USING (opportunity_id)
    UNION ALL
    SELECT d.created_at, d.created_by, 'decision', upper(d.decision) || ' ' || coalesce(c.campaign_name, 'general'), d.origin FROM decisions d LEFT JOIN campaigns c USING (sponsor_campaign_id)
  ) a ORDER BY at DESC NULLS LAST LIMIT 30`), "admin");
