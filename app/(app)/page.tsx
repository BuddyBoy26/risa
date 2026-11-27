"use client";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell, Legend } from "recharts";
import { useApp, useData } from "@/components/app-context";
import { Card, Stat, Tag, Loading, PageHeader, Badge } from "@/components/ui";
import { inr, pct, fmtDate } from "@/lib/format";
import type { Snapshot } from "@/lib/metrics";

type TrendPts = Record<string, { date: string; value: number; goal: number | null }[]>;
const tip = { contentStyle: { background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "var(--text)" } };

function attention(s: Snapshot) {
  const out: { tone: "bad" | "warn" | "good"; text: string; href: string }[] = [];
  const t = s.targets;
  if (t.confirmed_partnerships.gap) out.push({ tone: "bad", text: `${t.confirmed_partnerships.gap} confirmed partnerships short of the goal of ${t.confirmed_partnerships.goal} (${t.active_target?.target_version}).`, href: "/pipeline" });
  for (const c of s.campaigns.filter((c) => c.status === "stop" || c.status === "change"))
    out.push({ tone: c.status === "stop" ? "bad" : "warn", text: `${c.campaign_name}: ${c.status.toUpperCase()}: ${c.status_reason}`, href: "/campaigns" });
  const stuck = s.pipeline.deals.filter((d) => (d.stage === "negotiating" || d.stage === "proposal_sent") && d.days_in_stage >= 14);
  if (stuck.length && !t.event_passed) out.push({ tone: "warn", text: `${stuck.length} deals stuck 14+ days in proposal/negotiation (${inr(stuck.reduce((a, d) => a + d.proposed_value_inr, 0))} proposed).`, href: "/pipeline" });
  const uncollected = t.confirmed_value_inr - t.cash_collected_inr;
  if (uncollected > 0) out.push({ tone: "warn", text: `${inr(uncollected)} of confirmed value has no cash receipt logged.`, href: "/pipeline" });
  if (s.tasks.overdue) out.push({ tone: "warn", text: `${s.tasks.overdue} open tasks are past their due date.`, href: "/tasks" });
  const scale = s.campaigns.filter((c) => c.status === "scale");
  if (scale.length) out.push({ tone: "good", text: `Scale candidates: ${scale.map((c) => c.campaign_name).join(", ")}.`, href: "/campaigns" });
  return out;
}

export default function CommandCenter() {
  const { asOf, isAdmin, user } = useApp();
  const { data: s, error } = useData<Snapshot>((d) => `/api/snapshot?asOf=${d}`);
  const { data: tr } = useData<TrendPts>((d) => `/api/trend?metrics=confirmed,qualified&step=3&to=${d}`);
  if (!s) return <Loading error={error} />;
  const t = s.targets;
  const conf = t.confirmed_partnerships;
  const trendData = tr ? tr.confirmed.map((p, i) => ({ date: p.date.slice(5), confirmed: p.value, confirmedGoal: p.goal, qualified: tr.qualified[i]?.value, qualifiedGoal: tr.qualified[i]?.goal })) : [];
  const funnelData = s.funnel.stages.map((x) => ({ name: x.label, count: x.count, conv: x.conversion_from_previous_pct, unit: x.unit }));
  const byCampaign = [...s.campaigns].sort((a, b) => b.confirmed_value_inr - a.confirmed_value_inr).map((c) => ({ name: c.campaign_name, value: c.confirmed_value_inr, open: c.weighted_open_pipeline_inr, status: c.status }));
  const items = attention(s);

  return (
    <div className="space-y-4">
      <PageHeader
        title={isAdmin || !user ? "Command Center" : "Team overview"}
        desc={<>{!isAdmin && user && <>Read-only view of the whole team. <Link href="/me" className="text-accent underline">Your own dashboard</Link> has your deals and tasks. </>}Sponsorship funnel, targets and pipeline for the festival, as of the end of {fmtDate(asOf)} (IST). {t.event_passed ? <b>The event ({fmtDate(t.event_date)}) has already started.</b> : <>{t.days_to_event} days to the event ({fmtDate(t.event_date)}).</>}</>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <Stat label="Confirmed partnerships" value={<>{conf.actual}<span className="text-base text-muted"> / {conf.goal ?? "–"}</span></>} sub={`${pct(conf.attainment_pct)} of goal · gap ${conf.gap ?? "–"}`} tone={conf.gap ? "warn" : "good"} />
        <Stat label="Confirmed value" value={inr(t.confirmed_value_inr)} sub="Reported deal value, not cash" />
        <Stat label="Cash collected" value={inr(t.cash_collected_inr)} sub={s.funnel.cash_receipts_logged ? `${s.funnel.cash_receipts_logged} receipts logged` : "No receipts logged yet"} tag={<Tag kind="app" />} tone={t.cash_collected_inr < t.confirmed_value_inr ? "warn" : "good"} />
        <Stat label="Qualified brands" value={<>{t.qualified_brands.actual}<span className="text-base text-muted"> / {t.qualified_brands.goal ?? "–"}</span></>} sub={`${pct(t.qualified_brands.attainment_pct)} of goal`} tone={t.qualified_brands.gap ? "warn" : "good"} />
        <Stat label="Open pipeline" value={inr(s.pipeline.by_stage.filter((x) => ["prospecting", "contacted", "proposal_sent", "negotiating"].includes(x.stage)).reduce((a, x) => a + x.proposed_value_inr, 0))} sub={`${t.projection.open_deals} open deals`} />
        <Stat label="Projected partnerships" value={t.projection.projected_confirmed_partnerships} sub={t.projection.note ?? `Projected value ${inr(t.projection.projected_confirmed_value_inr)}`} tag={<Tag kind="assumption" />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Needs attention" subtitle="Generated from the decision rules and current data" className="xl:col-span-1">
          <ul className="space-y-2">
            {items.map((x, i) => (
              <li key={i}>
                <Link href={x.href} className="flex gap-2 rounded-lg p-1.5 text-sm hover:bg-panel-2">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${x.tone === "bad" ? "bg-bad" : x.tone === "warn" ? "bg-warn" : "bg-good"}`} />
                  <span>{x.text}</span>
                </Link>
              </li>
            ))}
            {!items.length && <li className="text-sm text-muted">Nothing flagged.</li>}
          </ul>
        </Card>

        <Card title="Sponsor funnel" subtitle="Brands → deals. % = conversion from the previous stage." className="xl:col-span-2">
          <div className="space-y-1.5">
            {funnelData.map((f, i) => {
              const max = funnelData[0].count || 1;
              return (
                <div key={f.name} className="grid grid-cols-[120px_1fr_90px] items-center gap-2 text-sm">
                  <span className="text-muted">{f.name}</span>
                  <div className="h-6 rounded bg-panel-2">
                    <div className="flex h-6 items-center rounded px-2 text-xs font-medium text-white" style={{ width: `${Math.max(4, (f.count / max) * 100)}%`, background: i >= 6 ? "var(--chart-2)" : "var(--chart-1)" }}>
                      <span className="num">{f.count}</span>
                    </div>
                  </div>
                  <span className="num text-right text-xs text-muted">{i === 0 ? f.unit : f.conv == null ? "–" : `${f.conv}%`}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">First 6 stages count brands; proposal and confirmed count deals. Positive replies: {s.funnel.positive_reply_brands} brands · opt-outs: {s.funnel.opt_out_brands}.</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Targets vs actuals over time" subtitle="Cumulative state every 3 days. Dashed = goal in force (revised 15 Mar).">
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={trendData} margin={{ left: -20, right: 8, top: 4 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--muted)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} />
                <Tooltip {...tip} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="confirmed" name="Confirmed" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                <Line type="stepAfter" dataKey="confirmedGoal" name="Confirmed goal" stroke="var(--chart-2)" strokeDasharray="5 4" dot={false} />
                <Line type="monotone" dataKey="qualified" name="Qualified" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                <Line type="stepAfter" dataKey="qualifiedGoal" name="Qualified goal" stroke="var(--chart-1)" strokeDasharray="5 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Confirmed value by campaign" subtitle="Bar colour = campaign status from the decision rules.">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={byCampaign} layout="vertical" margin={{ left: 40, right: 16 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: "var(--muted)" }} tickFormatter={(v) => inr(v)} />
                <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: "var(--muted)" }} />
                <Tooltip {...tip} formatter={(v) => [inr(Number(v)), "Confirmed"]} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                  {byCampaign.map((c) => <Cell key={c.name} fill={c.status === "scale" ? "var(--chart-2)" : c.status === "stop" ? "var(--bad)" : c.status === "change" ? "var(--chart-3)" : "var(--chart-1)"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">{s.campaigns.map((c) => <span key={c.campaign_id} className="text-xs text-muted">{c.campaign_name} <Badge value={c.status} /></span>)}</div>
        </Card>
      </div>

      <Card title="Pipeline by stage" subtitle="Latest stage of every opportunity as of the selected date">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {s.pipeline.by_stage.map((b) => (
            <Link href="/pipeline" key={b.stage} className="rounded-lg border border-line p-3 hover:bg-panel-2">
              <div className="text-xs text-muted">{b.label}</div>
              <div className="num text-lg font-semibold">{b.deals}</div>
              <div className="num text-xs text-muted">{inr(b.proposed_value_inr)}</div>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
