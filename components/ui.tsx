"use client";
import type { ReactNode, ButtonHTMLAttributes } from "react";

export function Card({ title, subtitle, right, children, className = "" }: { title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line bg-panel p-4 ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone, tag }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad"; tag?: ReactNode }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "";
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>{label}</span>
        {tag}
      </div>
      <div className={`num mt-1 whitespace-nowrap text-2xl font-semibold ${color}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

const STATUS: Record<string, string> = {
  scale: "bg-good-soft text-good", keep: "bg-accent-soft text-accent", change: "bg-warn-soft text-warn", stop: "bg-bad-soft text-bad", too_early: "bg-panel-2 text-muted",
  partner_confirmed: "bg-good-soft text-good", lost: "bg-bad-soft text-bad", withdrawn: "bg-bad-soft text-bad", negotiating: "bg-accent-soft text-accent", proposal_sent: "bg-accent-soft text-accent",
  todo: "bg-panel-2 text-muted", in_progress: "bg-accent-soft text-accent", blocked: "bg-bad-soft text-bad", done: "bg-good-soft text-good",
  high: "bg-bad-soft text-bad", medium: "bg-warn-soft text-warn", low: "bg-panel-2 text-muted", hold: "bg-panel-2 text-muted",
};
export function Badge({ value, label }: { value: string; label?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS[value] ?? "bg-panel-2 text-muted"}`}>{label ?? value.replace(/_/g, " ")}</span>;
}

/** Where a number comes from: source data, simulated assumption, app-entered, or derived assumption. */
export function Tag({ kind }: { kind: "source" | "simulated" | "assumption" | "app" }) {
  const m = { source: ["Source", "bg-panel-2 text-muted"], simulated: ["Simulated", "bg-warn-soft text-warn"], assumption: ["Assumption", "bg-warn-soft text-warn"], app: ["App data", "bg-accent-soft text-accent"] }[kind];
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${m[1]}`}>{m[0]}</span>;
}

export function Button({ variant = "default", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" | "danger" }) {
  const v = {
    default: "border border-line bg-panel hover:bg-panel-2",
    primary: "bg-accent text-white hover:opacity-90",
    ghost: "hover:bg-panel-2",
    danger: "border border-line text-bad hover:bg-bad-soft",
  }[variant];
  return <button {...p} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${v} ${className}`} />;
}

export const inputCls = "w-full rounded-lg border border-line bg-panel px-2.5 py-1.5 text-sm outline-none focus:border-accent";

export function Loading({ error }: { error?: string | null }) {
  return <div className="p-6 text-sm text-muted">{error ? <span className="text-bad">Error: {error}</span> : "Loading…"}</div>;
}

export function PageHeader({ title, desc, right }: { title: string; desc?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {desc && <p className="mt-1 max-w-3xl text-sm text-muted">{desc}</p>}
      </div>
      {right}
    </div>
  );
}
