"use client";
import { useEffect, useRef, useState } from "react";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Badge, Loading, PageHeader, Button, inputCls } from "@/components/ui";
import { fmtDate } from "@/lib/format";

interface Task { task_id: number; title: string; description: string | null; owner_id: string | null; due_date: string | null; status: string; priority: string; linked_type: string | null; linked_id: string | null; origin: string; created_by: string | null }
interface Decision { decision_id: number; campaign_name: string | null; decision: string; rationale: string | null; evidence: string | null; decided_on: string; origin: string }
const STATUSES = ["todo", "in_progress", "blocked", "done"];

function NewTask({ onDone }: { onDone: () => void }) {
  const { meta, asOf, isAdmin, user } = useApp();
  const [f, setF] = useState({ title: "", owner_id: "", due_date: asOf, priority: "medium", linked: "" });
  const ownerOpts = isAdmin ? meta?.owners ?? [] : meta?.owners.filter((o) => o.owner_id === user?.owner_id) ?? [];
  const [err, setErr] = useState<string | null>(null);
  const linkOpts = [
    ...(meta?.campaigns.map((c) => ({ v: `campaign:${c.id}`, l: `Campaign · ${c.name}` })) ?? []),
    ...(meta?.opportunities.map((o) => ({ v: `opportunity:${o.id}`, l: `Deal · ${o.brand_name}` })) ?? []),
  ];
  return (
    <div className="grid gap-2 md:grid-cols-[1fr_150px_150px_110px_200px_auto]">
      <input className={inputCls} placeholder="New task…" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <select className={inputCls} value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })}><option value="">{isAdmin ? "Owner…" : "Me"}</option>{ownerOpts.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}</select>
      <input type="date" className={inputCls} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
      <select className={inputCls} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{["high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select>
      <select className={inputCls} value={f.linked} onChange={(e) => setF({ ...f, linked: e.target.value })}><option value="">Link to…</option>{linkOpts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
      <Button variant="primary" disabled={f.title.trim().length < 3} onClick={async () => {
        const [lt, lid] = f.linked ? f.linked.split(":") : [null, null];
        try {
          await send("/api/tasks", "POST", { title: f.title.trim(), owner_id: f.owner_id || null, due_date: f.due_date || null, priority: f.priority, linked_type: lt, linked_id: lid });
          setF({ ...f, title: "", linked: "" }); setErr(null); onDone();
        } catch (e) { setErr(String(e)); }
      }}>Add</Button>
      {err && <div className="text-xs text-bad md:col-span-6">{err}</div>}
    </div>
  );
}

export default function Tasks() {
  const { asOf, refresh, ownerName, meta, isAdmin, user, canEditTask } = useApp();
  const { data: tasks, error } = useData<Task[]>(() => "/api/tasks");
  const { data: decisions } = useData<Decision[]>(() => "/api/decisions");
  const [view, setView] = useState<"board" | "list">("board");
  const [ownerF, setOwnerF] = useState("");
  const defaulted = useRef(false);
  useEffect(() => {
    if (user && !defaulted.current) { defaulted.current = true; if (!isAdmin && user.owner_id) setOwnerF(user.owner_id); }
  }, [user, isAdmin]);
  if (!tasks) return <Loading error={error} />;
  const shown = tasks.filter((t) => !ownerF || t.owner_id === ownerF);
  const patch = async (id: number, body: Partial<Task>) => { await send(`/api/tasks/${id}`, "PATCH", body); refresh(); };
  const link = (t: Task) => !t.linked_id ? null : t.linked_type === "campaign" ? meta?.campaigns.find((c) => c.id === t.linked_id)?.name ?? t.linked_id : meta?.opportunities.find((o) => o.id === t.linked_id)?.brand_name ?? t.linked_id;
  const overdue = (t: Task) => t.status !== "done" && !!t.due_date && t.due_date < asOf;

  const TaskCard = ({ t }: { t: Task }) => (
    <div className="rounded-lg border border-line bg-panel p-2.5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium leading-tight">{t.title}</span>
        <Badge value={t.priority} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
        <span>{ownerName(t.owner_id)}</span>
        <span className={overdue(t) ? "font-medium text-bad" : ""}>{t.due_date ? `due ${fmtDate(t.due_date)}` : "no due date"}{overdue(t) ? " · overdue" : ""}</span>
        {link(t) && <span>↳ {link(t)}</span>}
        {t.origin === "copilot" && <span className="text-accent">via Copilot</span>}
        {t.created_by && <span>by @{t.created_by}</span>}
      </div>
      {canEditTask(t) && <div className="mt-2 flex gap-1">
        <select className={`${inputCls} py-0.5 text-xs`} value={t.status} onChange={(e) => patch(t.task_id, { status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
        {isAdmin && <select className={`${inputCls} py-0.5 text-xs`} value={t.owner_id ?? ""} onChange={(e) => patch(t.task_id, { owner_id: e.target.value || null })}><option value="">Unassigned</option>{meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}</select>}
        <input type="date" className={`${inputCls} py-0.5 text-xs`} value={t.due_date ?? ""} onChange={(e) => patch(t.task_id, { due_date: e.target.value || null })} />
        <Button variant="ghost" className="px-1.5 py-0.5 text-xs" title="Delete" onClick={async () => { await send(`/api/tasks/${t.task_id}`, "DELETE"); refresh(); }}>✕</Button>
      </div>}
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tasks & decisions"
        desc={`Execution tracker for the sponsorship team. "Overdue" is judged against the selected date (${fmtDate(asOf)}). Tasks proposed by the Copilot appear here once you confirm them.`}
        right={
          <div className="flex gap-2">
            <select className={`${inputCls} w-auto`} value={ownerF} onChange={(e) => setOwnerF(e.target.value)}><option value="">All owners</option>{meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}{o.owner_id === user?.owner_id ? " (me)" : ""}</option>)}</select>
            <Button onClick={() => setView(view === "board" ? "list" : "board")}>{view === "board" ? "List view" : "Board view"}</Button>
          </div>
        }
      />
      <Card><NewTask onDone={refresh} /></Card>
      {view === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATUSES.map((st) => (
            <div key={st} className="rounded-xl border border-line bg-panel-2 p-2">
              <div className="mb-2 px-1 text-xs font-semibold">{st.replace("_", " ").toUpperCase()} <span className="text-muted">({shown.filter((t) => t.status === st).length})</span></div>
              <div className="space-y-2">{shown.filter((t) => t.status === st).map((t) => <TaskCard key={t.task_id} t={t} />)}</div>
            </div>
          ))}
        </div>
      ) : (
        <Card>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr className="border-b border-line">{["#", "Task", "Owner", "Due", "Priority", "Status", "Linked", "Origin"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{shown.map((t) => (
              <tr key={t.task_id} className="border-b border-line last:border-0">
                <td className="num px-2 py-2 text-muted">{t.task_id}</td><td className="px-2">{t.title}</td><td className="px-2">{ownerName(t.owner_id)}</td>
                <td className={`num px-2 ${overdue(t) ? "text-bad" : ""}`}>{fmtDate(t.due_date)}</td><td className="px-2"><Badge value={t.priority} /></td><td className="px-2"><Badge value={t.status} /></td><td className="px-2 text-xs">{link(t) ?? "–"}</td><td className="px-2 text-xs">{t.origin}</td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}
      <Card title="Decision log" subtitle={isAdmin ? "Scale / change / stop calls with the evidence at the time. Log from the Campaigns page or via the Copilot." : "Scale / change / stop calls made by the growth lead (admin), with the evidence at the time."}>
        {!decisions?.length ? <p className="text-sm text-muted">No decisions logged yet.</p> : (
          <ul className="space-y-2">{decisions.map((d) => (
            <li key={d.decision_id} className="rounded-lg border border-line p-2.5 text-sm">
              <div className="flex items-center gap-2"><Badge value={d.decision === "scale" ? "scale" : d.decision === "stop" ? "stop" : d.decision === "change" ? "change" : "hold"} label={d.decision.toUpperCase()} /><span className="font-medium">{d.campaign_name ?? "General"}</span><span className="text-xs text-muted">{fmtDate(d.decided_on)} · {d.origin}</span></div>
              {d.rationale && <p className="mt-1">{d.rationale}</p>}
              {d.evidence && <p className="mt-0.5 text-xs text-muted">Evidence: {d.evidence}</p>}
            </li>))}</ul>
        )}
      </Card>
    </div>
  );
}
