import { handle } from "@/lib/api";
import { setBudget } from "@/lib/actions";
export const POST = handle(async (db, me, req: Request) => setBudget(db, me, await req.json()), "admin");
