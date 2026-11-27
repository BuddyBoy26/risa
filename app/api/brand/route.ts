import { handle, asOfParam } from "@/lib/api";
import { loadDataset } from "@/lib/data";
import { brandDetail, buildCtx, istDate } from "@/lib/metrics";
export const dynamic = "force-dynamic";
export const GET = handle(async (db, _me, req: Request) => {
  const ds = await loadDataset(db);
  return brandDetail(buildCtx(ds, asOfParam(req, istDate(ds.event.history_end))), new URL(req.url).searchParams.get("q") ?? "");
});
