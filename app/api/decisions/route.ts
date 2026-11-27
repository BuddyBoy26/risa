import { handle } from "@/lib/api";
import { logDecision } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handle(async (db) => db.query(`SELECT d.*, c.campaign_name FROM decisions d LEFT JOIN campaigns c USING (sponsor_campaign_id) ORDER BY decided_on DESC, decision_id DESC`));
export const POST = handle(async (db, me, req: Request) => logDecision(db, me, await req.json()), "admin");
