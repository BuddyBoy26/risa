"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./app-context";
import { Copilot } from "./copilot";
import { Button, inputCls } from "./ui";

const NAV = [
  { href: "/", label: "Command Center" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/pipeline", label: "Pipeline & Cash" },
  { href: "/tasks", label: "Tasks & Decisions" },
  { href: "/data", label: "Data & Rules" },
];

function DateBar() {
  const { asOf, setAsOf, meta } = useApp();
  if (!meta || !asOf) return <div className="h-8" />;
  const marks = [
    { d: "2025-02-15", l: "15 Feb" },
    { d: "2025-03-15", l: "Target revised" },
    { d: "2025-04-11", l: "Eve of fest" },
    { d: meta.history_end, l: "Latest" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs text-muted" htmlFor="asof">Data as of</label>
      <input id="asof" type="date" className={`${inputCls} w-auto py-1`} min={meta.history_start} max={meta.history_end} value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
      <div className="hidden gap-1 lg:flex">
        {marks.map((m) => (
          <button key={m.d} onClick={() => setAsOf(m.d)} className={`rounded-md px-2 py-1 text-xs ${asOf === m.d ? "bg-accent-soft text-accent" : "text-muted hover:bg-panel-2"}`}>{m.l}</button>
        ))}
      </div>
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem("sgc.copilot") === "closed" || window.innerWidth < 1024) setOpen(false); } catch {}
  }, []);
  const toggle = (v: boolean) => { setOpen(v); try { localStorage.setItem("sgc.copilot", v ? "open" : "closed"); } catch {} };

  return (
    <div className="flex h-dvh overflow-hidden">
      <nav className="hidden w-52 shrink-0 flex-col border-r border-line bg-panel md:flex">
        <div className="border-b border-line px-4 py-4">
          <div className="text-sm font-semibold leading-tight">Sponsor Growth Center</div>
          <div className="mt-0.5 text-[11px] text-muted">College fest · Mumbai</div>
        </div>
        <div className="flex-1 space-y-0.5 p-2">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`block rounded-lg px-3 py-2 text-sm ${path === n.href ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-panel-2 hover:text-ink"}`}>{n.label}</Link>
          ))}
        </div>
        <div className="p-3 text-[11px] leading-snug text-muted">Source data: CampusFest 2025 sponsor dataset (synthetic).</div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2">
          <div className="flex gap-1 overflow-x-auto md:hidden">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-md px-2 py-1 text-xs ${path === n.href ? "bg-accent-soft text-accent" : "text-muted"}`}>{n.label}</Link>
            ))}
          </div>
          <DateBar />
          {!open && <Button variant="primary" onClick={() => toggle(true)}>Ask Copilot</Button>}
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
      </div>
      {open && (
        <div className="fixed inset-0 z-20 lg:static lg:z-auto lg:w-[400px] lg:shrink-0">
          <Copilot onClose={() => toggle(false)} />
        </div>
      )}
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <Frame>{children}</Frame>
    </AppProvider>
  );
}
