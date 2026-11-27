import { handle } from "@/lib/api";
import { updateTask, deleteTask } from "@/lib/actions";
type P = { params: Promise<{ id: string }> };
export const PATCH = handle(async (db, me, req: Request, { params }: P) => updateTask(db, me, Number((await params).id), await req.json()));
export const DELETE = handle(async (db, me, _req: Request, { params }: P) => { await deleteTask(db, me, Number((await params).id)); return { ok: true }; });
