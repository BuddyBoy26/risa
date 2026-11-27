import { handle } from "@/lib/api";
import { createTask } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handle(async (db) => db.query("SELECT * FROM tasks ORDER BY CASE status WHEN 'done' THEN 1 ELSE 0 END, due_date NULLS LAST, task_id"));
export const POST = handle(async (db, me, req: Request) => createTask(db, me, await req.json()));
