import { handle } from "@/lib/api";
import { changeStage } from "@/lib/actions";
export const POST = handle(async (db, req: Request) => changeStage(db, await req.json()));
