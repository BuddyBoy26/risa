"use client";
import { useState } from "react";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Badge, Tag, Loading, PageHeader, Button, inputCls } from "@/components/ui";
import { inr, pct } from "@/lib/format";
import type { Snapshot } from "@/lib/metrics";

type Camp = Snapshot["campaigns"][number];

function DecisionForm({ c, onDone }: { c: Camp; onDone: () => void }) {
  const { asOf } = useApp();
  const [decision, setDecision] = useState(c.status === "too_early" || c.status === "keep" ? "hold" : c.status);
  const [rationale, setRationale] = useState(c.status_reason);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-panel-2 p-3">
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} w-auto`} value={decision} onChange={(e) => setDecision(e.target.value)}>
          {["scale", "change", "stop", "hold"].map((d) => <option key={d}>{d}</option>)}
        </select>
        <input className={`${inputCls} flex-1`} value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Rationale" />
        <Button variant="primary" onClick={async () => {
          try {
            await send("/api/decisions", "POST", { sponsor_campaign_id: c.campaign_id, decision, rationale, evidence: `As of ${asOf}: ${c.confirmed}/${c.opportunities} opps confirmed, reply rate ${c.reply_rate_pct}%, bottleneck ${c.bottleneck?.from}→${c.bottleneck?.to} ${c.bottleneck?.conversion_pct}%`, decided_on: asOf });
            onDone();
          } catch (e) { setErr(String(e)); }
        }}>Save decision</Button>
      </div>
      {err && <div className="text-xs text-bad">{err}</div>}
    </div>
  );
}

function BudgetCell({ c }: { c: Camp }) {
  const { refresh, isAdmin } = useApp();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(String(c.budget_inr ?? 0));
  if (!isAdmin) return <span className="num">{inr(c.budget_inr)}</span>;
  if (!edit) return <button className="num underline decoration-dotted" title="Click to edit (simulated)" onClick={() => setEdit(true)}>{inr(c.budget_inr)}</button>;
  return (
    <span className="flex gap-1">
      <input className={`${inputCls} w-24 py-0.5`} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} autoFocus />
      <Button className="px-2 py-0.5 text-xs" onClick={async () => { await send("/api/budgets", "POST", { sponsor_campaign_id: c.campaign_id, budget_inr: Number(v) }); setEdit(false); refresh(); }}>Save</Button>
    </span>
  );
}

export default function Campaigns() {
  const { refresh, meta, isAdmin } = useApp();
  const { data: s, error } = useData<Snapshot>((d) => `/api/snapshot?asOf=${d}`);
  const [open, setOpen] = useState<string | null>(null);
  if (!s) return <Loading error={error} />;

  return (
    <div className="space-y-4">
      <PageHeader title="Campaign diagnostics" desc="Which sponsor-acquisition campaigns are working, where each one leaks, and what the decision rules say to do. Brand-level stages are attributed to the campaign that first sourced the brand; deals to their originating campaign." />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {s.campaigns.map((c) => (
          <Card key={c.campaign_id} title={<span className="flex items-center gap-2">{c.campaign_name} <Badge value={c.status} /></span>} subtitle={`${c.campaign_id} · ${c.channel} · ${c.owner_name}`}>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><div className="num text-lg font-semibold">{c.confirmed}<span className="text-sm text-muted">/{c.opportunities}</span></div><div className="text-[11px] text-muted">confirmed / opps</div></div>
              <div><div className="num text-lg font-semibold">{inr(c.confirmed_value_inr)}</div><div className="text-[11px] text-muted">confirmed value</div></div>
              <div><div className="num text-lg font-semibold">{pct(c.reply_rate_pct)}</div><div className="text-[11px] text-muted">reply rate</div></div>
            </div>
            <p className="mt-3 text-sm">{c.status_reason}</p>
            {c.bottleneck && <p className="mt-1 text-xs text-muted">Biggest leak: {c.bottleneck.from} → {c.bottleneck.to} ({c.bottleneck.conversion_pct}%)</p>}
            <div className="mt-2 flex items-center justify-between text-xs text-muted">
              <span className="flex items-center gap-1">Cost / confirmed: {c.cost_per_confirmed_inr ? inr(c.cost_per_confirmed_inr) : "–"} <Tag kind="simulated" /></span>
              {isAdmin && <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => setOpen(open === c.campaign_id ? null : c.campaign_id)}>Log decision</Button>}
            </div>
            {open === c.campaign_id && <DecisionForm c={c} onDone={() => { setOpen(null); refresh(); }} />}
          </Card>
        ))}
      </div>

      <Card title="Stage-by-stage metrics" subtitle="Budgets and spend are simulated assumptions (the dataset has no spend). Admins can click a budget to edit it; analytics update immediately." right={<Tag kind="simulated" />}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                {["Campaign", "Touches", "Reached", "Replied", "Positive", "Meetings", "Qualified", "Opps", "Proposals", "Confirmed", "Lost", "Open", "Win rate (closed)", "Confirmed ₹", "Weighted open ₹", "Budget", "Spend to date", "₹ sponsor per ₹ spent"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {s.campaigns.map((c) => (
                <tr key={c.campaign_id} className="num border-b border-line last:border-0">
                  <td className="px-2 py-2 font-medium">{c.campaign_name}</td>
                  <td className="px-2">{c.source_touches}</td>
                  <td className="px-2">{c.brands_reached}</td>
                  <td className="px-2">{c.brands_replied}</td>
                  <td className="px-2">{c.positive_reply_brands}</td>
                  <td className="px-2">{c.meetings_held}</td>
                  <td className="px-2">{c.qualified_brands}</td>
                  <td className="px-2">{c.opportunities}</td>
                  <td className="px-2">{c.proposals}</td>
                  <td className="px-2 font-semibold">{c.confirmed}</td>
                  <td className="px-2">{c.lost_or_withdrawn}</td>
                  <td className="px-2">{c.open_deals}</td>
                  <td className="px-2">{pct(c.win_rate_closed_pct)}</td>
                  <td className="px-2">{inr(c.confirmed_value_inr)}</td>
                  <td className="px-2">{inr(c.weighted_open_pipeline_inr)}</td>
                  <td className="px-2"><BudgetCell c={c} /></td>
                  <td className="px-2">{inr(c.simulated_spend_to_date_inr)}</td>
                  <td className="px-2">{c.sponsor_inr_per_rupee_spent ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="By owner" subtitle="Brand ownership vs deal ownership: a capacity and handoff check">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr className="border-b border-line">{["Owner", "Brands owned", "Deals owned", "Confirmed", "Confirmed ₹", "Open ₹", "Overdue tasks"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{s.owners.map((o) => (
              <tr key={o.owner_id} className="num border-b border-line last:border-0">
                <td className="px-2 py-2 font-medium">{o.owner_name}</td><td className="px-2">{o.brands_owned}</td><td className="px-2">{o.opportunities_owned}</td><td className="px-2">{o.confirmed}</td><td className="px-2">{inr(o.confirmed_value_inr)}</td><td className="px-2">{inr(o.open_pipeline_inr)}</td><td className="px-2">{o.overdue_tasks}</td>
              </tr>))}</tbody>
          </table>
        </Card>
        <Card title="By industry" subtitle="Which sponsor categories respond and convert">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr className="border-b border-line">{["Industry", "Brands", "Reply rate", "Meetings", "Qualified", "Opps", "Confirmed", "Confirmed ₹"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{s.industries.map((r) => (
              <tr key={r.industry} className="num border-b border-line last:border-0">
                <td className="px-2 py-2 font-medium">{r.industry}</td><td className="px-2">{r.brands}</td><td className="px-2">{pct(r.reply_rate_pct)}</td><td className="px-2">{r.meetings_held}</td><td className="px-2">{r.qualified}</td><td className="px-2">{r.opportunities}</td><td className="px-2">{r.confirmed}</td><td className="px-2">{inr(r.confirmed_value_inr)}</td>
              </tr>))}</tbody>
          </table>
        </Card>
      </div>

      <Card title="Decision rules (scale / change / stop)" subtitle="Applied automatically to every campaign; the Copilot cites the same rules">
        <ul className="list-disc space-y-1 pl-5 text-sm">{meta?.rule_text.map((r) => <li key={r}>{r}</li>)}</ul>
      </Card>
    </div>
  );
}
