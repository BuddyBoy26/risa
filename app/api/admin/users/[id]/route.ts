import { handle } from "@/lib/api";
import { updateUser } from "@/lib/auth/users";
type P = { params: Promise<{ id: string }> };
/** Change role, linked owner, active flag, display name, or reset the password. */
export const PATCH = handle(async (db, me, req: Request, { params }: P) => updateUser(db, me, Number((await params).id), await req.json()), "admin");
