"use client";
import { useState } from "react";
import { useApp, useData, send } from "@/components/app-context";
import { Card, Loading, PageHeader, Button, Tag } from "@/components/ui";
import { inr } from "@/lib/format";
import type { Snapshot } from "@/lib/metrics";

export default function DataPage() {
  const { meta, refresh, isAdmin } = useApp();
  const { data: s, error } = useData<Snapshot>((d) => `/api/snapshot?asOf=${d}`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!s || !meta) return <Loading error={error} />;
  const dn = s.data_notes;

  return (
    <div className="space-y-4">
      <PageHeader title="Data & rules" desc="Where every number comes from, what is assumed, and what the data cannot tell you." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Sources" subtitle={`Database: ${meta.db === "neon" ? "Neon Postgres" : "local embedded Postgres (PGlite)"}`}>
          <ul className="space-y-2 text-sm">
            <li className="flex gap-2"><Tag kind="source" /> CampusFest 2025 sponsor dataset (synthetic): brands, contacts, 6 campaigns, interactions, qualification history, opportunities + stage history, targets, activations. Loaded unchanged.</li>
            <li className="flex gap-2"><Tag kind="app" /> Entered in this app: stage changes (appended as new history versions), tasks, cash receipts, decisions, budget edits.</li>
            <li className="flex gap-2"><Tag kind="simulated" /> Campaign budgets and spend to date (the dataset has no spend).</li>
            <li className="flex gap-2"><Tag kind="assumption" /> Projection win probabilities by stage: {Object.entries(meta.stage_win_prob).map(([k, v]) => `${k} ${v * 100}%`).join(", ")}.</li>
          </ul>
          <div className="mt-3 text-xs text-muted">Import retries removed: {dn.duplicates_removed.interactions} interactions, {dn.duplicates_removed.qualification_history} qualification versions, {dn.duplicates_removed.opportunity_history} opportunity versions.</div>
        </Card>
        <Card title="What the data cannot answer" subtitle="The Copilot is instructed to say so instead of guessing">
          <ul className="list-disc space-y-1 pl-5 text-sm">{dn.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </Card>
      </div>

      <Card title="Funnel definitions">
        <table className="w-full text-sm">
          <tbody>{s.funnel.stages.map((x) => (
            <tr key={x.key} className="border-b border-line last:border-0"><td className="w-40 py-1.5 font-medium">{x.label}</td><td className="text-xs text-muted">{x.unit}</td><td className="py-1.5">{x.definition}</td></tr>
          ))}</tbody>
        </table>
        <p className="mt-2 text-xs text-muted">A selected date means the end of that day in Asia/Kolkata. Histories use the latest version at or before the date; nothing later leaks into earlier snapshots.</p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Simulated budgets" right={<Tag kind="simulated" />}>
          <table className="w-full text-sm"><tbody>{meta.budgets.map((b) => (
            <tr key={b.sponsor_campaign_id} className="border-b border-line last:border-0"><td className="py-1.5">{meta.campaigns.find((c) => c.id === b.sponsor_campaign_id)?.name}</td><td className="num">{inr(b.budget_inr)}</td><td className="text-xs text-muted">{b.source === "user_edited" ? "edited in app" : b.cost_basis}</td></tr>
          ))}</tbody></table>
        </Card>
        {isAdmin && <Card title="Reset to original data" subtitle="Restores the source dataset and default tasks/budgets. Clears stage edits, cash receipts and decisions.">
          <Button variant="danger" disabled={busy} onClick={async () => {
            if (!confirm("Reset all data to the original dataset? Stage edits, tasks, cash receipts and decisions made in the app will be lost.")) return;
            setBusy(true);
            try { await send("/api/admin/reset", "POST"); setMsg("Reset complete."); refresh(); } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
          }}>{busy ? "Resetting…" : "Reset data"}</Button>
          {msg && <p className="mt-2 text-sm text-muted">{msg}</p>}
          <p className="mt-2 text-xs text-muted">Login accounts are kept.</p>
        </Card>}
      </div>
    </div>
  );
}
