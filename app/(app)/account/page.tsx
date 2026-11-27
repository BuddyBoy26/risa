"use client";
import { useState } from "react";
import { useApp, send } from "@/components/app-context";
import { Card, Button, Loading, PageHeader, inputCls } from "@/components/ui";

export default function Account() {
  const { user, ownerName, signOut } = useApp();
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!user) return <Loading />;
  const mismatch = f.confirm.length > 0 && f.next !== f.confirm;

  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title="Your account" />
      <Card title={user.display_name} subtitle={`@${user.username}`}>
        <dl className="grid grid-cols-[140px_1fr] gap-y-1 text-sm">
          <dt className="text-muted">Role</dt><dd>{user.role === "admin" ? "Admin (full access)" : "Team member"}</dd>
          <dt className="text-muted">Works as owner</dt><dd>{user.owner_id ? ownerName(user.owner_id) : "–"}</dd>
          <dt className="text-muted">Can change</dt><dd>{user.role === "admin" ? "Everything, including budgets, decisions, users and data reset" : "Your own deals (stage, cash) and tasks"}</dd>
        </dl>
      </Card>
      <Card title="Change password">
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          try { await send("/api/auth/password", "POST", { current: f.current, next: f.next }); setMsg({ ok: true, text: "Password changed." }); setF({ current: "", next: "", confirm: "" }); }
          catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
        }}>
          <input type="password" autoComplete="current-password" className={inputCls} placeholder="Current password" aria-label="Current password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
          <input type="password" autoComplete="new-password" className={inputCls} placeholder="New password (8+ characters)" aria-label="New password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
          <input type="password" autoComplete="new-password" className={inputCls} placeholder="Repeat new password" aria-label="Repeat new password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          {mismatch && <p className="text-xs text-bad">The new passwords don&apos;t match.</p>}
          {msg && <p className={`text-xs ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
          <Button type="submit" variant="primary" disabled={!f.current || f.next.length < 8 || f.next !== f.confirm}>Change password</Button>
        </form>
      </Card>
      <Button onClick={signOut}>Sign out</Button>
    </div>
  );
}
