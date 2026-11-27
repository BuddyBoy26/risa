import { handle } from "@/lib/api";
import { changeOwnPassword } from "@/lib/auth/users";
/** Any signed-in user can change their own password (current password required). */
export const POST = handle(async (db, me, req: Request) => changeOwnPassword(db, me, await req.json()));
