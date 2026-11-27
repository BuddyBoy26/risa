import { handle } from "@/lib/api";
import { loadDataset } from "@/lib/data";
import { trend, istDate } from "@/lib/metrics";
export const dynamic = "force-dynamic";
export const GET = handle(async (db, _me, req: Request) => {
  const ds = await loadDataset(db);
  const p = new URL(req.url).searchParams;
  const to = p.get("to") ?? istDate(ds.event.history_end);
  const from = p.get("from") ?? istDate(ds.event.history_start);
  const metrics = (p.get("metrics") ?? "confirmed,qualified").split(",");
  const step = Number(p.get("step") ?? 7);
  const out: Record<string, ReturnType<typeof trend>> = {};
  for (const m of metrics) out[m] = trend(ds, m, from, to, step, { campaign: p.get("campaign") ?? undefined });
  return out;
});
