import { handle } from "@/lib/api";
import { setBudget } from "@/lib/actions";
export const POST = handle(async (db, req: Request) => setBudget(db, await req.json()));
