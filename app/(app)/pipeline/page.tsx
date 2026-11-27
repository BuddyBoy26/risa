"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Badge, Tag, Loading, PageHeader, Button, inputCls } from "@/components/ui";
import { inr, fmtDate } from "@/lib/format";
import type { Snapshot } from "@/lib/metrics";

type Deal = Snapshot["pipeline"]["deals"][number];
const COLS = ["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed", "lost", "withdrawn"];
const LABEL: Record<string, string> = { prospecting: "Prospecting", contacted: "Contacted", proposal_sent: "Proposal sent", negotiating: "Negotiating", partner_confirmed: "Confirmed", lost: "Lost", withdrawn: "Withdrawn" };

interface BrandDetail {
  found: boolean;
  brand?: { brand_name: string; industry: string; owner_name: string; acquisition_campaign_id: string };
  current_qualification?: string;
  contacts?: { name: string; job_title: string }[];
  interactions?: { at: string; campaign: string; event: string; outcome: string }[];
  opportunities?: { opportunity_id: string; stage_history: { date: string; stage: string; source: string }[] }[];
}

function DealDrawer({ deal, onClose }: { deal: Deal; onClose: () => void }) {
  const { asOf, refresh, canEditDeal } = useApp();
  const editable = canEditDeal(deal.owner_id);
  const { data: b } = useData<BrandDetail>((d) => `/api/brand?q=${deal.brand_id}&asOf=${d}`);
  const [stage, setStage] = useState(deal.stage);
  const [value, setValue] = useState(String(deal.confirmed_value_inr || deal.proposed_value_inr));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    try {
      await send("/api/opportunities/stage", "POST", { opportunity_id: deal.opportunity_id, stage, effective_date: asOf, confirmed_value_inr: stage === "partner_confirmed" ? Number(value) : null, proposed_value_inr: stage !== "partner_confirmed" ? Number(value) : null, note: note || null });
      setMsg("Saved as a new stage version effective end of " + fmtDate(asOf));
      refresh();
    } catch (e) { setMsg(String(e)); }
  };
  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/30" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-panel p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold">{deal.brand_name}</h2>
            <p className="text-xs text-muted">{deal.opportunity_id} · {deal.industry} · {deal.campaign_name} · owner {deal.owner_name}</p>
          </div>
          <Button variant="ghost" onClick={onClose}>✕</Button>
        </div>
        {!editable ? (
          <div className="mt-4 rounded-lg bg-panel-2 p-3 text-xs text-muted">Read-only: this deal belongs to {deal.owner_name}. Only the deal owner or an admin can change its stage or log cash.</div>
        ) : (
        <div className="mt-4 space-y-2 rounded-lg bg-panel-2 p-3">
          <div className="text-xs font-medium text-muted">Update stage (effective end of {fmtDate(asOf)})</div>
          <div className="flex gap-2">
            <select className={inputCls} value={stage} onChange={(e) => setStage(e.target.value)}>{COLS.map((c) => <option key={c} value={c}>{LABEL[c]}</option>)}</select>
            <input className={`${inputCls} w-32`} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} title={stage === "partner_confirmed" ? "Confirmed value ₹" : "Proposed value ₹"} />
          </div>
          <input className={inputCls} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="primary" onClick={save}>Save stage</Button>
          {msg && <div className="text-xs text-muted">{msg}</div>}
          <p className="text-[11px] text-muted">Edits are appended to the deal&apos;s history, so snapshots before this date are unchanged.</p>
        </div>
        )}
        {!b ? <p className="mt-4 text-sm text-muted">Loading brand…</p> : b.found && (
          <div className="mt-4 space-y-4 text-sm">
            <div><span className="text-muted">Qualification:</span> <Badge value={b.current_qualification ?? "unknown"} /> · <span className="text-muted">Brand owner:</span> {b.brand?.owner_name}</div>
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Stage history</div>
              <ul className="space-y-0.5">{b.opportunities?.find((o) => o.opportunity_id === deal.opportunity_id)?.stage_history.map((h, i) => <li key={i} className="num text-xs">{fmtDate(h.date)}: {LABEL[h.stage] ?? h.stage} {h.source === "app" && <Tag kind="app" />}</li>)}</ul>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Contacts</div>
              <ul>{b.contacts?.map((c, i) => <li key={i} className="text-xs">{c.name}: {c.job_title}</li>)}</ul>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Interaction timeline</div>
              <ul className="space-y-0.5">{b.interactions?.map((x, i) => <li key={i} className="num text-xs">{fmtDate(x.at)} · {x.campaign} · {x.event.replace(/_/g, " ")} ({x.outcome})</li>)}</ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CashSection({ s }: { s: Snapshot }) {
  const { asOf, refresh, canEditDeal, isAdmin } = useApp();
  const { data: receipts } = useData<{ receipt_id: number; opportunity_id: string; brand_name: string; amount_inr: number; received_on: string; note: string | null; owner_id: string | null; created_by: string | null }[]>(() => "/api/cash");
  const confirmed = s.pipeline.deals.filter((d) => d.stage === "partner_confirmed");
  const loggable = confirmed.filter((d) => canEditDeal(d.owner_id));
  const [opp, setOpp] = useState("");
  const [amt, setAmt] = useState("");
  const [date, setDate] = useState(asOf);
  const [err, setErr] = useState<string | null>(null);
  const totalConf = confirmed.reduce((a, d) => a + d.confirmed_value_inr, 0);
  const totalCash = confirmed.reduce((a, d) => a + d.cash_received_inr, 0);
  return (
    <Card title="Cash collection" subtitle="The source data has no bank receipts. Log money as it arrives; 'Cash collected' everywhere comes only from this log." right={<Tag kind="app" />}>
      <div className="mb-3 grid grid-cols-3 gap-3 text-center">
        <div><div className="num text-lg font-semibold">{inr(totalConf)}</div><div className="text-xs text-muted">confirmed value</div></div>
        <div><div className="num text-lg font-semibold text-good">{inr(totalCash)}</div><div className="text-xs text-muted">cash received (≤ {fmtDate(asOf)})</div></div>
        <div><div className="num text-lg font-semibold text-warn">{inr(totalConf - totalCash)}</div><div className="text-xs text-muted">outstanding</div></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} w-auto flex-1`} value={opp} onChange={(e) => { setOpp(e.target.value); const d = confirmed.find((x) => x.opportunity_id === e.target.value); if (d) setAmt(String(d.confirmed_value_inr - d.cash_received_inr)); }}>
          <option value="">{isAdmin ? "Confirmed deal…" : "One of your confirmed deals…"}</option>
          {loggable.map((d) => <option key={d.opportunity_id} value={d.opportunity_id}>{d.brand_name}: {inr(d.confirmed_value_inr)} (received {inr(d.cash_received_inr)})</option>)}
        </select>
        <input className={`${inputCls} w-32`} placeholder="Amount ₹" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ""))} />
        <input type="date" className={`${inputCls} w-auto`} value={date} onChange={(e) => setDate(e.target.value)} />
        <Button variant="primary" disabled={!opp || !amt} onClick={async () => {
          try { await send("/api/cash", "POST", { opportunity_id: opp, amount_inr: Number(amt), received_on: date }); setOpp(""); setAmt(""); setErr(null); refresh(); } catch (e) { setErr(String(e)); }
        }}>Log receipt</Button>
      </div>
      {err && <div className="mt-1 text-xs text-bad">{err}</div>}
      {!!receipts?.length && (
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="py-1.5">Received</th><th>Brand</th><th>Amount</th><th>Logged by</th><th /></tr></thead>
          <tbody>{receipts.map((r) => (
            <tr key={r.receipt_id} className="num border-b border-line last:border-0">
              <td className="py-1.5">{fmtDate(r.received_on)}</td><td>{r.brand_name}</td><td>{inr(r.amount_inr, { exact: true })}</td><td className="text-xs text-muted">{r.created_by ?? "–"}</td>
              <td className="text-right">{canEditDeal(r.owner_id) && <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={async () => { await send(`/api/cash?id=${r.receipt_id}`, "DELETE"); refresh(); }}>Remove</Button>}</td>
            </tr>))}</tbody>
        </table>
      )}
    </Card>
  );
}

export default function Pipeline() {
  const { meta, asOf, user, isAdmin } = useApp();
  const { data: s, error } = useData<Snapshot>((d) => `/api/snapshot?asOf=${d}`);
  const [owner, setOwner] = useState("");
  // Members start on their own deals (they can still switch to "All owners" to see the team).
  const defaulted = useRef(false);
  useEffect(() => {
    if (user && !defaulted.current) { defaulted.current = true; if (!isAdmin && user.owner_id) setOwner(user.owner_id); }
  }, [user, isAdmin]);
  const [camp, setCamp] = useState("");
  const [sel, setSel] = useState<Deal | null>(null);
  const deals = useMemo(() => (s?.pipeline.deals ?? []).filter((d) => (!owner || d.owner_id === owner) && (!camp || d.campaign_id === camp)), [s, owner, camp]);
  if (!s) return <Loading error={error} />;
  const current = sel ? s.pipeline.deals.find((d) => d.opportunity_id === sel.opportunity_id) ?? sel : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pipeline & cash"
        desc={`Every partner opportunity at its latest stage as of ${fmtDate(asOf)}. Click a deal to see its history and update its stage.`}
        right={
          <div className="flex gap-2">
            <select className={`${inputCls} w-auto`} value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">All owners</option>{meta?.owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}{o.owner_id === user?.owner_id ? " (me)" : ""}</option>)}</select>
            <select className={`${inputCls} w-auto`} value={camp} onChange={(e) => setCamp(e.target.value)}><option value="">All campaigns</option>{meta?.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </div>
        }
      />
      <div className="flex gap-3 overflow-x-auto pb-2">
        {COLS.map((col) => {
          const ds = deals.filter((d) => d.stage === col);
          return (
            <div key={col} className="w-60 shrink-0 rounded-xl border border-line bg-panel-2 p-2">
              <div className="mb-2 flex items-center justify-between px-1 text-xs">
                <span className="font-semibold">{LABEL[col]}</span>
                <span className="num text-muted">{ds.length} · {inr(ds.reduce((a, d) => a + (col === "partner_confirmed" ? d.confirmed_value_inr : d.proposed_value_inr), 0))}</span>
              </div>
              <div className="space-y-2">
                {ds.map((d) => (
                  <button key={d.opportunity_id} onClick={() => setSel(d)} className="block w-full rounded-lg border border-line bg-panel p-2.5 text-left hover:border-accent">
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-sm font-medium leading-tight">{d.brand_name}</span>
                      {d.last_change_source === "app" && <Tag kind="app" />}
                    </div>
                    <div className="num mt-1 text-xs text-muted">{inr(col === "partner_confirmed" ? d.confirmed_value_inr : d.proposed_value_inr)} · {d.owner_name.split(" ")[0]}</div>
                    <div className="mt-0.5 text-[11px] text-muted">{d.campaign_name} · {d.days_in_stage}d in stage</div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <CashSection s={s} />
      {current && <DealDrawer key={current.opportunity_id + current.stage} deal={current} onClose={() => setSel(null)} />}
    </div>
  );
}
