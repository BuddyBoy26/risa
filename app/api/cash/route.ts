import { handle } from "@/lib/api";
import { logCash, deleteCash } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handle(async (db) => db.query(`SELECT r.*, o.brand_name FROM cash_receipts r LEFT JOIN opportunities o USING (opportunity_id) ORDER BY received_on DESC, receipt_id DESC`));
export const POST = handle(async (db, req: Request) => logCash(db, await req.json()));
export const DELETE = handle(async (db, req: Request) => { await deleteCash(db, Number(new URL(req.url).searchParams.get("id"))); return { ok: true }; });
