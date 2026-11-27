import { handle } from "@/lib/api";
import { changeStage } from "@/lib/actions";
export const POST = handle(async (db, me, req: Request) => changeStage(db, me, await req.json()));
