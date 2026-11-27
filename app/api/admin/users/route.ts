import { handle } from "@/lib/api";
import { listUsers, createUser } from "@/lib/auth/users";
export const dynamic = "force-dynamic";
export const GET = handle(async (db) => listUsers(db), "admin");
export const POST = handle(async (db, _me, req: Request) => createUser(db, await req.json()), "admin");
