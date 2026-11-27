import { handle } from "@/lib/api";
import { logCash, deleteCash } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handle(async (db) => db.query(`SELECT r.*, o.brand_name, (SELECT h.owner_id FROM opportunity_history h WHERE h.opportunity_id = r.opportunity_id ORDER BY h.effective_at DESC, h.row_id DESC LIMIT 1) AS owner_id FROM cash_receipts r LEFT JOIN opportunities o USING (opportunity_id) ORDER BY received_on DESC, receipt_id DESC`));
export const POST = handle(async (db, me, req: Request) => logCash(db, me, await req.json()));
export const DELETE = handle(async (db, me, req: Request) => { await deleteCash(db, me, Number(new URL(req.url).searchParams.get("id"))); return { ok: true }; });
