// Quick engine check: node --import tsx scripts/check.ts [YYYY-MM-DD]
import { getDb } from "../lib/db";
import { loadDataset } from "../lib/data";
import { snapshot } from "../lib/metrics";
(async () => {
  const db = await getDb();
  const ds = await loadDataset(db);
  const s = snapshot(ds, process.argv[2] ?? "2025-04-20");
  console.log(db.kind);
  console.table(s.funnel.stages.map(({ key, count, conversion_from_previous_pct }) => ({ key, count, conversion_from_previous_pct })));
  console.log(JSON.stringify({ t: s.targets, dn: s.data_notes.duplicates_removed }, null, 1));
  console.table(s.campaigns.map((c) => ({ id: c.campaign_id, reached: c.brands_reached, rep: c.reply_rate_pct, meet: c.meetings_held, q: c.qualified_brands, opp: c.opportunities, conf: c.confirmed, val: c.confirmed_value_inr, status: c.status, bn: c.bottleneck && `${c.bottleneck.from}->${c.bottleneck.to} ${c.bottleneck.conversion_pct}` })));
  console.table(s.owners);
  process.exit(0);
})();
