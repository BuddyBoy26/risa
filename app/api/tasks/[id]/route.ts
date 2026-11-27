import { handle } from "@/lib/api";
import { updateTask, deleteTask } from "@/lib/actions";
type P = { params: Promise<{ id: string }> };
export const PATCH = handle(async (db, req: Request, { params }: P) => updateTask(db, Number((await params).id), await req.json()));
export const DELETE = handle(async (db, _req: Request, { params }: P) => { await deleteTask(db, Number((await params).id)); return { ok: true }; });
