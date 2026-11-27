import { cookies } from "next/headers";
import { z } from "zod";
import type { Db } from "../db";
import { hashPassword, verifyPassword } from "./password";
import { SESSION_COOKIE, verifySession, type Role } from "./session";

/** The signed-in user, as re-read from the DB (so role changes and deactivation apply immediately). */
export interface Me { user_id: number; username: string; display_name: string; role: Role; owner_id: string | null }

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const nowIso = () => new Date().toISOString();

export async function currentUser(db: Db): Promise<Me | null> {
  const p = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!p) return null;
  const [u] = await db.query<Me & { active: boolean }>(
    "SELECT user_id, username, display_name, role, owner_id, active FROM app_users WHERE user_id = $1", [p.uid]);
  if (!u || !u.active) return null;
  return { user_id: u.user_id, username: u.username, display_name: u.display_name, role: u.role, owner_id: u.owner_id };
}

// ---------- demo accounts ----------
/** Default demo passwords (override with ADMIN_PASSWORD / MEMBER_PASSWORD before the first run of a deployment). */
export const DEFAULT_ADMIN_PASSWORD = "admin123";
export const DEFAULT_MEMBER_PASSWORD = "team123";

export async function seedUsersIfEmpty(db: Db) {
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM app_users");
  if (Number(n) > 0) return;
  const t = nowIso();
  const admin = await hashPassword(process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD);
  await db.query(
    "INSERT INTO app_users (username, display_name, password_hash, role, owner_id, created_at) VALUES ($1,$2,$3,'admin',NULL,$4)",
    ["admin", "Growth Lead (Admin)", admin, t]);
  const owners = await db.query<{ owner_id: string; owner_name: string }>("SELECT owner_id, owner_name FROM owners ORDER BY owner_id");
  const memberPw = process.env.MEMBER_PASSWORD || DEFAULT_MEMBER_PASSWORD;
  for (const o of owners) {
    await db.query(
      "INSERT INTO app_users (username, display_name, password_hash, role, owner_id, created_at) VALUES ($1,$2,$3,'member',$4,$5) ON CONFLICT (username) DO NOTHING",
      [o.owner_name.split(" ")[0].toLowerCase(), o.owner_name, await hashPassword(memberPw), o.owner_id, t]);
  }
}

// ---------- login (with a simple in-memory throttle per username) ----------
const fails = new Map<string, { n: number; until: number }>();
const MAX_FAILS = 5, LOCK_MS = 60_000;

export async function login(db: Db, username: string, password: string) {
  const key = username.trim().toLowerCase();
  const f = fails.get(key);
  if (f && f.until > Date.now()) throw new HttpError(429, "Too many failed attempts. Try again in a minute.");
  const [u] = await db.query<{ user_id: number; password_hash: string; active: boolean; role: Role }>(
    "SELECT user_id, password_hash, active, role FROM app_users WHERE lower(username) = $1", [key]);
  const ok = u && u.active && (await verifyPassword(password, u.password_hash));
  if (!ok) {
    const n = (f && f.until <= Date.now() && f.n >= MAX_FAILS ? 0 : f?.n ?? 0) + 1;
    fails.set(key, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    throw new HttpError(401, "Wrong username or password.");
  }
  fails.delete(key);
  await db.query("UPDATE app_users SET last_login_at = $1 WHERE user_id = $2", [nowIso(), u.user_id]);
  return u;
}

// ---------- user management (admin) ----------
const Username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "3-32 chars: letters, digits, . _ -");
const Password = z.string().min(8, "at least 8 characters").max(200);
export const NewUserInput = z.object({
  username: Username, display_name: z.string().trim().min(2).max(80), password: Password,
  role: z.enum(["admin", "member"]), owner_id: z.string().nullish(),
});
export const UserPatch = z.object({
  display_name: z.string().trim().min(2).max(80).optional(), role: z.enum(["admin", "member"]).optional(),
  owner_id: z.string().nullish(), active: z.boolean().optional(), password: Password.optional(),
});

async function checkOwner(db: Db, role: string, owner_id: string | null | undefined) {
  if (role === "member" && !owner_id) throw new HttpError(400, "A member must be linked to a team owner (whose deals and tasks they work on).");
  if (owner_id && !(await db.query("SELECT 1 FROM owners WHERE owner_id = $1", [owner_id])).length) throw new HttpError(400, `Unknown owner: ${owner_id}`);
}

export async function listUsers(db: Db) {
  return db.query("SELECT u.user_id, u.username, u.display_name, u.role, u.owner_id, o.owner_name, u.active, u.created_at, u.last_login_at FROM app_users u LEFT JOIN owners o USING (owner_id) ORDER BY u.role, u.username");
}

export async function createUser(db: Db, raw: unknown) {
  const u = NewUserInput.parse(raw);
  await checkOwner(db, u.role, u.owner_id);
  if ((await db.query("SELECT 1 FROM app_users WHERE lower(username) = $1", [u.username])).length) throw new HttpError(409, `Username "${u.username}" is taken.`);
  const [row] = await db.query(
    "INSERT INTO app_users (username, display_name, password_hash, role, owner_id, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING user_id, username, display_name, role, owner_id, active",
    [u.username, u.display_name, await hashPassword(u.password), u.role, u.role === "member" ? u.owner_id : u.owner_id ?? null, nowIso()]);
  return row;
}

export async function updateUser(db: Db, me: Me, id: number, raw: unknown) {
  const p = UserPatch.parse(raw);
  const [cur] = await db.query<{ role: string; owner_id: string | null }>("SELECT role, owner_id FROM app_users WHERE user_id = $1", [id]);
  if (!cur) throw new HttpError(404, `User ${id} not found`);
  if (id === me.user_id && (p.active === false || p.role === "member")) throw new HttpError(400, "You can't deactivate or demote your own account (you'd lock yourself out).");
  const role = p.role ?? cur.role;
  const owner = p.owner_id !== undefined ? p.owner_id : cur.owner_id;
  await checkOwner(db, role, owner);
  const sets: string[] = [], vals: unknown[] = [];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (p.display_name !== undefined) add("display_name", p.display_name);
  if (p.role !== undefined) add("role", p.role);
  if (p.owner_id !== undefined) add("owner_id", p.owner_id ?? null);
  if (p.active !== undefined) add("active", p.active);
  if (p.password !== undefined) add("password_hash", await hashPassword(p.password));
  if (!sets.length) throw new HttpError(400, "Nothing to update");
  vals.push(id);
  const [row] = await db.query(`UPDATE app_users SET ${sets.join(", ")} WHERE user_id = $${vals.length} RETURNING user_id, username, display_name, role, owner_id, active`, vals);
  return row;
}

export async function changeOwnPassword(db: Db, me: Me, raw: unknown) {
  const { current, next } = z.object({ current: z.string(), next: Password }).parse(raw);
  const [u] = await db.query<{ password_hash: string }>("SELECT password_hash FROM app_users WHERE user_id = $1", [me.user_id]);
  if (!u || !(await verifyPassword(current, u.password_hash))) throw new HttpError(400, "Current password is wrong.");
  await db.query("UPDATE app_users SET password_hash = $1 WHERE user_id = $2", [await hashPassword(next), me.user_id]);
  return { ok: true };
}

// ---------- permissions (used by every write, from the UI and from Copilot confirmations) ----------
export const isAdmin = (me: Me) => me.role === "admin";

export function requireAdmin(me: Me, what = "This action") {
  if (!isAdmin(me)) throw new HttpError(403, `${what} is admin-only.`);
}

/** Current owner of a deal = owner on its latest history version. */
export async function dealOwner(db: Db, opportunityId: string) {
  const [r] = await db.query<{ owner_id: string }>("SELECT owner_id FROM opportunity_history WHERE opportunity_id = $1 ORDER BY effective_at DESC, row_id DESC LIMIT 1", [opportunityId]);
  return r?.owner_id ?? null;
}

export async function requireDealAccess(db: Db, me: Me, opportunityId: string) {
  if (isAdmin(me)) return;
  const owner = await dealOwner(db, opportunityId);
  if (!owner || owner !== me.owner_id) throw new HttpError(403, `Only the deal's owner or an admin can change ${opportunityId}.`);
}

export async function requireTaskAccess(db: Db, me: Me, taskId: number) {
  if (isAdmin(me)) return;
  const [t] = await db.query<{ owner_id: string | null; created_by: string | null }>("SELECT owner_id, created_by FROM tasks WHERE task_id = $1", [taskId]);
  if (!t) throw new HttpError(404, `Task ${taskId} not found`);
  if (t.owner_id !== me.owner_id && t.created_by !== me.username) throw new HttpError(403, `Task ${taskId} belongs to someone else. Only its owner or an admin can change it.`);
}

/** Members may only assign tasks to themselves. */
export function requireTaskOwnerAllowed(me: Me, ownerId: string | null | undefined) {
  if (isAdmin(me) || ownerId === undefined) return;
  if (ownerId !== me.owner_id) throw new HttpError(403, "Team members can only assign tasks to themselves. Ask an admin to assign others.");
}
