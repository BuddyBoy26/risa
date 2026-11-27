"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Stat, Badge, Tag, Loading, PageHeader, inputCls } from "@/components/ui";
import { inr, pct, fmtDate } from "@/lib/format";

interface MeData {
  as_of: string;
  owner: { owner_id: string; owner_name: string };
  viewing_as_admin: boolean;
  kpis: {
    confirmed: number; confirmed_value_inr: number; cash_received_inr: number; cash_outstanding_inr: number;
    open_deals: number; open_pipeline_inr: number; weighted_pipeline_inr: number; win_rate_pct: number | null;
    open_tasks: number; overdue_tasks: number; share_of_team_confirmed_pct: number | null; team_rank: number; team_size: number;
  };
  funnel: { stages: { key: string; label: string; unit: string; count: number; conversion_from_previous_pct: number | null }[] };
  deals: { opportunity_id: string; brand_name: string; stage: string; proposed_value_inr: number; confirmed_value_inr: number; cash_received_inr: number; days_in_stage: number; campaign_name: string | null; industry: string | null }[];
  tasks: { task_id: number; title: string; owner_id: string | null; due_date: string | null; status: string; priority: string }[];
  team: { owner_id: string; owner_name: string; confirmed: number; confirmed_value_inr: number; open_deals: number; open_pipeline_inr: number; overdue_tasks: number }[];
  attention: { kind: "task" | "deal" | "cash"; severity: string; text: string; ref: string }[];
  stalled_after_days: number;
}

const OPEN = ["prospecting", "contacted", "proposal_sent", "negotiating"];
const STAGE_LABEL: Record<string, string> = { prospecting: "Prospecting", contacted: "Contacted", proposal_sent: "Proposal sent", negotiating: "Negotiating", partner_confirmed: "Confirmed", lost: "Lost", withdrawn: "Withdrawn" };

function MyDashboard() {
  const { asOf, isAdmin, meta, refresh, user } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const [owner, setOwner] = useState(params.get("owner") ?? "");
  useEffect(() => {
    if (isAdmin && !owner && meta?.owners.length) setOwner(meta.owners[0].owner_id);
  }, [isAdmin, owner, meta]);
  const { data: d, error } = useData<MeData>((a) => (isAdmin && !owner ? null : `/api/me?asOf=${a}${isAdmin ? `&owner=${owner}` : ""}`));
  if (!user) return <Loading />;
  if (!d || (isAdmin && d.owner.owner_id !== owner)) return <Loading error={error} />;
  const k = d.kpis;
  const first = d.owner.owner_name.split(" ")[0];
  const mine = !d.viewing_as_admin;
  const maxCount = Math.max(1, ...d.funnel.stages.filter((s) => s.unit === "brands").map((s) => s.count));
  const openDeals = d.deals.filter((x) => OPEN.includes(x.stage)).sort((a, b) => b.days_in_stage - a.days_in_stage);
  const doneDeals = d.deals.filter((x) => !OPEN.includes(x.stage));

  return (
    <div className="space-y-4">
      <PageHeader
        title={mine ? `Hi ${first}, here's your dashboard` : `${d.owner.owner_name}'s dashboard`}
        desc={<>Your deals, brands and tasks as of the end of {fmtDate(asOf)}. {mine ? <>You can update your own deals and tasks; the <Link className="text-accent underline" href="/">team overview</Link> is read-only.</> : "Admin view of a team member's personal dashboard."}</>}
        right={isAdmin && (
          <select className={`${inputCls} w-auto`} value={owner} onChange={(e) => { setOwner(e.target.value); router.replace(`/me?owner=${e.target.value}`); }} aria-label="Team member">
            {meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
          </select>
        )}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <Stat label="Confirmed partnerships" value={k.confirmed} sub={`${inr(k.confirmed_value_inr)} confirmed value`} tone={k.confirmed ? "good" : undefined} />
        <Stat label="Cash received" value={inr(k.cash_received_inr)} sub={k.cash_outstanding_inr ? `${inr(k.cash_outstanding_inr)} not yet logged` : "Nothing outstanding"} tag={<Tag kind="app" />} tone={k.cash_outstanding_inr ? "warn" : "good"} />
        <Stat label="Open deals" value={k.open_deals} sub={`${inr(k.open_pipeline_inr)} proposed · ${inr(k.weighted_pipeline_inr)} weighted`} />
        <Stat label="Win rate" value={pct(k.win_rate_pct)} sub="Confirmed ÷ all deals owned" />
        <Stat label="Tasks" value={<>{k.open_tasks}<span className="text-base text-muted"> open</span></>} sub={k.overdue_tasks ? `${k.overdue_tasks} overdue` : "None overdue"} tone={k.overdue_tasks ? "bad" : undefined} />
        <Stat label="Team rank" value={<>#{k.team_rank}<span className="text-base text-muted"> of {k.team_size}</span></>} sub={`${pct(k.share_of_team_confirmed_pct)} of team confirmations`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={mine ? "Needs your attention" : "Needs attention"} subtitle={`Overdue tasks, deals idle ${d.stalled_after_days}+ days, and confirmed money not yet logged`}>
          {!d.attention.length ? <p className="text-sm text-muted">All clear.</p> : (
            <ul className="space-y-2">
              {d.attention.slice(0, 10).map((a, i) => (
                <li key={i} className="flex gap-2 text-sm">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.severity === "high" ? "bg-bad" : "bg-warn"}`} />
                  <Link href={a.kind === "task" ? "/tasks" : "/pipeline"} className="hover:underline">{a.text}</Link>
                </li>
              ))}
              {d.attention.length > 10 && <li className="text-xs text-muted">+{d.attention.length - 10} more</li>}
            </ul>
          )}
        </Card>

        <Card title="Your funnel" subtitle="Brands you own, by furthest stage reached; then your deals">
          <ul className="space-y-1.5">
            {d.funnel.stages.filter((s) => s.unit !== "INR").map((s) => (
              <li key={s.key} className="text-xs">
                <div className="flex justify-between"><span>{s.label}</span><span className="num text-muted">{s.count}{s.conversion_from_previous_pct != null && ` · ${s.conversion_from_previous_pct}%`}</span></div>
                <div className="mt-0.5 h-1.5 rounded bg-panel-2"><div className="h-1.5 rounded bg-accent" style={{ width: `${s.unit === "brands" ? (s.count / maxCount) * 100 : Math.min(100, (s.count / maxCount) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Team leaderboard" subtitle="Confirmed partnerships by deal owner">
          <table className="w-full text-sm">
            <tbody>{d.team.map((o, i) => (
              <tr key={o.owner_id} className={`border-b border-line last:border-0 ${o.owner_id === d.owner.owner_id ? "font-semibold text-accent" : ""}`}>
                <td className="num w-6 py-1.5 text-muted">{i + 1}</td>
                <td>{o.owner_name}{o.owner_id === d.owner.owner_id && (mine ? " (you)" : "")}</td>
                <td className="num text-right">{o.confirmed}</td>
                <td className="num text-right text-muted">{inr(o.confirmed_value_inr)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="min-w-0" title={`Open deals (${openDeals.length})`} subtitle="Longest-idle first. Update stages and log cash on the Pipeline page." right={<Link href="/pipeline" className="text-xs text-accent hover:underline">Open pipeline →</Link>}>
          {!openDeals.length ? <p className="text-sm text-muted">No open deals.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="py-1.5 font-medium">Brand</th><th className="font-medium">Stage</th><th className="text-right font-medium">Proposed</th><th className="text-right font-medium">Idle</th></tr></thead>
                <tbody>{openDeals.map((x) => (
                  <tr key={x.opportunity_id} className="border-b border-line last:border-0">
                    <td className="py-1.5">{x.brand_name}<div className="text-[11px] text-muted">{x.campaign_name}</div></td>
                    <td><Badge value={x.stage} label={STAGE_LABEL[x.stage]} /></td>
                    <td className="num text-right">{inr(x.proposed_value_inr)}</td>
                    <td className={`num text-right ${x.days_in_stage >= d.stalled_after_days ? "text-warn" : "text-muted"}`}>{x.days_in_stage}d</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {!!doneDeals.length && <p className="mt-2 text-xs text-muted">Closed: {doneDeals.filter((x) => x.stage === "partner_confirmed").length} confirmed, {doneDeals.filter((x) => x.stage !== "partner_confirmed").length} lost/withdrawn.</p>}
        </Card>

        <Card className="min-w-0" title={`Tasks (${d.tasks.filter((t) => t.status !== "done").length} open)`} right={<Link href="/tasks" className="text-xs text-accent hover:underline">All tasks →</Link>}>
          {!d.tasks.length ? <p className="text-sm text-muted">No tasks assigned.</p> : (
            <ul className="space-y-1.5">
              {[...d.tasks].sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (a.due_date ?? "9").localeCompare(b.due_date ?? "9")).map((t) => {
                const overdue = t.status !== "done" && !!t.due_date && t.due_date < asOf;
                return (
                  <li key={t.task_id} className="flex items-center gap-2 text-sm">
                    <div className="w-28 shrink-0"><select aria-label="Status" className={`${inputCls} py-0.5 text-xs`} value={t.status} disabled={!mine && !isAdmin}
                      onChange={async (e) => { await send(`/api/tasks/${t.task_id}`, "PATCH", { status: e.target.value }); refresh(); }}>
                      {["todo", "in_progress", "blocked", "done"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                    </select></div>
                    <span className={`min-w-0 flex-1 truncate ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                    <Badge value={t.priority} />
                    <span className={`num shrink-0 text-xs ${overdue ? "text-bad" : "text-muted"}`}>{t.due_date ? fmtDate(t.due_date) : "–"}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function MePage() {
  return <Suspense fallback={<Loading />}><MyDashboard /></Suspense>;
}
