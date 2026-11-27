"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Badge, Button, Loading, PageHeader, inputCls } from "@/components/ui";
import { inr, fmtDate } from "@/lib/format";
import type { Snapshot } from "@/lib/metrics";

interface UserRow { user_id: number; username: string; display_name: string; role: "admin" | "member"; owner_id: string | null; owner_name: string | null; active: boolean; last_login_at: string | null }
interface Activity { at: string | null; actor: string | null; kind: string; what: string; detail: string | null }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");

function NewUser({ onDone }: { onDone: () => void }) {
  const { meta } = useApp();
  const empty = { username: "", display_name: "", password: "", role: "member", owner_id: "" };
  const [f, setF] = useState(empty);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_110px_160px_auto]">
      <input className={inputCls} placeholder="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
      <input className={inputCls} placeholder="Display name" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} />
      <input className={inputCls} type="password" placeholder="Password (8+ chars)" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      <select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} aria-label="Role"><option value="member">member</option><option value="admin">admin</option></select>
      <select className={inputCls} value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })} aria-label="Linked owner">
        <option value="">{f.role === "admin" ? "No owner link" : "Link to owner…"}</option>
        {meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
      </select>
      <Button variant="primary" onClick={async () => {
        try {
          await send("/api/admin/users", "POST", { ...f, owner_id: f.owner_id || null });
          setMsg({ ok: true, text: `Created @${f.username.toLowerCase()}.` }); setF(empty); onDone();
        } catch (e) { setMsg({ ok: false, text: String(e instanceof Error ? e.message : e) }); }
      }}>Add user</Button>
      {msg && <div className={`text-xs md:col-span-6 ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</div>}
    </div>
  );
}

function UserRowView({ u, onDone }: { u: UserRow; onDone: () => void }) {
  const { meta, user } = useApp();
  const [pw, setPw] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const self = u.user_id === user?.user_id;
  const patch = async (body: Record<string, unknown>) => {
    try { await send(`/api/admin/users/${u.user_id}`, "PATCH", body); setErr(null); onDone(); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; }
  };
  return (
    <>
      <tr className={`border-b border-line ${u.active ? "" : "opacity-50"}`}>
        <td className="py-2 pr-2"><div className="font-medium">{u.display_name}{self && <span className="text-xs text-muted"> (you)</span>}</div><div className="text-xs text-muted">@{u.username}</div></td>
        <td className="pr-2">
          <select aria-label="Role" className={`${inputCls} w-28 py-0.5 text-xs`} value={u.role} disabled={self} onChange={(e) => patch({ role: e.target.value })}>
            <option value="member">member</option><option value="admin">admin</option>
          </select>
        </td>
        <td className="pr-2">
          <select aria-label="Linked owner" className={`${inputCls} w-36 py-0.5 text-xs`} value={u.owner_id ?? ""} onChange={(e) => patch({ owner_id: e.target.value || null })}>
            <option value="">–</option>
            {meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
          </select>
        </td>
        <td className="pr-2 text-xs text-muted">{when(u.last_login_at)}</td>
        <td className="whitespace-nowrap text-right">
          {pw === null ? <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => setPw("")}>Reset password</Button> : (
            <span className="inline-flex gap-1">
              <input type="password" autoComplete="new-password" aria-label="New password" className={`${inputCls} w-32 py-0.5 text-xs`} placeholder="new password" value={pw} onChange={(e) => setPw(e.target.value)} />
              <Button className="px-2 py-0.5 text-xs" onClick={async () => { if (await patch({ password: pw })) setPw(null); }}>Save</Button>
              <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => setPw(null)}>✕</Button>
            </span>
          )}
          {!self && <Button variant={u.active ? "danger" : "default"} className="ml-1 px-2 py-0.5 text-xs" onClick={() => patch({ active: !u.active })}>{u.active ? "Deactivate" : "Reactivate"}</Button>}
        </td>
      </tr>
      {err && <tr><td colSpan={5} className="pb-2 text-xs text-bad">{err}</td></tr>}
    </>
  );
}

export default function AdminConsole() {
  const { refresh, user, isAdmin } = useApp();
  const router = useRouter();
  // Live role from the DB (via /api/meta); the API also refuses non-admins.
  useEffect(() => { if (user && !isAdmin) router.replace("/me"); }, [user, isAdmin, router]);
  const { data: users, error } = useData<UserRow[]>(() => (user && isAdmin ? "/api/admin/users" : null));
  const { data: s } = useData<Snapshot>((d) => `/api/snapshot?asOf=${d}`);
  const { data: activity } = useData<Activity[]>(() => (user && isAdmin ? "/api/admin/activity" : null));
  if (!users) return <Loading error={error} />;
  const team = s ? [...s.owners].sort((a, b) => b.confirmed - a.confirmed) : [];
  const accountFor = (ownerId: string) => users.filter((u) => u.owner_id === ownerId && u.role === "member" && u.active).map((u) => `@${u.username}`).join(", ");

  return (
    <div className="space-y-4">
      <PageHeader title="Admin console" desc="Team performance, accounts and an audit trail of every change made in the app. Only admins can see this page." />

      <Card title="Team performance" subtitle="Per deal owner, as of the selected date. Open a member's dashboard to see exactly what they see.">
        {!s ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr className="border-b border-line">{["Owner", "Login", "Brands", "Deals", "Confirmed", "Confirmed value", "Open deals", "Open pipeline", "Open tasks", "Overdue", ""].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{team.map((o) => (
                <tr key={o.owner_id} className="num border-b border-line last:border-0">
                  <td className="px-2 py-2 font-sans font-medium">{o.owner_name}</td>
                  <td className="px-2 font-sans text-xs text-muted">{accountFor(o.owner_id) || "no account"}</td>
                  <td className="px-2">{o.brands_owned}</td><td className="px-2">{o.opportunities_owned}</td>
                  <td className="px-2 font-semibold">{o.confirmed}</td><td className="px-2">{inr(o.confirmed_value_inr)}</td>
                  <td className="px-2">{o.open_deals}</td><td className="px-2">{inr(o.open_pipeline_inr)}</td>
                  <td className="px-2">{o.open_tasks}</td><td className={`px-2 ${o.overdue_tasks ? "text-bad" : ""}`}>{o.overdue_tasks}</td>
                  <td className="px-2 text-right font-sans"><Link className="text-xs text-accent hover:underline" href={`/me?owner=${o.owner_id}`}>Dashboard →</Link></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Users & roles" subtitle="Admins: full access. Members: read everything; change only their own deals, cash and tasks. A member must be linked to a deal owner.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="py-2 font-medium">User</th><th className="font-medium">Role</th><th className="font-medium">Works as owner</th><th className="font-medium">Last sign-in</th><th /></tr></thead>
            <tbody>{users.map((u) => <UserRowView key={u.user_id} u={u} onDone={refresh} />)}</tbody>
          </table>
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-2 text-xs font-medium text-muted">Add a user</div>
          <NewUser onDone={refresh} />
        </div>
      </Card>

      <Card title="Recent activity" subtitle="Changes made in the app (the source dataset is unchanged), newest first">
        {!activity?.length ? <p className="text-sm text-muted">No changes yet.</p> : (
          <ul className="divide-y divide-line text-sm">
            {activity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2 py-1.5">
                <Badge value={a.kind === "decision" ? "hold" : a.kind === "cash" ? "done" : a.kind === "stage" ? "in_progress" : "todo"} label={a.kind} />
                <span className="min-w-0 flex-1">{a.what}{a.detail && <span className="text-xs text-muted"> · {a.detail}</span>}</span>
                <span className="text-xs text-muted">{a.actor ? `@${a.actor}` : "unknown"} · {when(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-muted">Changes made before accounts existed show as &quot;unknown&quot;. Dates on the data are separate from when the change was made (e.g. a stage change effective {fmtDate("2025-04-05")}).</p>
      </Card>
    </div>
  );
}
