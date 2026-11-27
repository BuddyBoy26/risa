"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./app-context";
import { Copilot } from "./copilot";
import { Button, inputCls } from "./ui";

/** Separate navigation per role: admins land on the team Command Center, members on their own dashboard. */
const NAV_ADMIN = [
  { href: "/", label: "Command Center" },
  { href: "/admin", label: "Admin console" },
  { href: "/me", label: "Member dashboards" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/pipeline", label: "Pipeline & Cash" },
  { href: "/tasks", label: "Tasks & Decisions" },
  { href: "/data", label: "Data & Rules" },
];
const NAV_MEMBER = [
  { href: "/me", label: "My dashboard" },
  { href: "/", label: "Team overview" },
  { href: "/pipeline", label: "Pipeline & Cash" },
  { href: "/tasks", label: "Tasks" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/data", label: "Data & Rules" },
];

function UserCard() {
  const { user, signOut } = useApp();
  if (!user) return null;
  return (
    <div className="border-t border-line p-3">
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{user.display_name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</div>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{user.display_name}</div>
          <div className="text-[11px] text-muted">{user.role === "admin" ? "Admin" : "Team member"} · @{user.username}</div>
        </div>
      </div>
      <div className="mt-2 flex gap-1">
        <Link href="/account" className="flex-1 rounded-md px-2 py-1 text-center text-xs text-muted hover:bg-panel-2 hover:text-ink">Account</Link>
        <button onClick={signOut} className="flex-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-panel-2 hover:text-ink">Sign out</button>
      </div>
    </div>
  );
}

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
  const { user, isAdmin, signOut } = useApp();
  const NAV = !user ? [] : isAdmin ? NAV_ADMIN : NAV_MEMBER;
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
        <div className="px-3 pb-2 text-[11px] leading-snug text-muted">Source data: CampusFest 2025 sponsor dataset (synthetic).</div>
        <UserCard />
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2">
          <div className="flex gap-1 overflow-x-auto md:hidden">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-md px-2 py-1 text-xs ${path === n.href ? "bg-accent-soft text-accent" : "text-muted"}`}>{n.label}</Link>
            ))}
          </div>
          <DateBar />
          <div className="flex items-center gap-2">
            {user && <button onClick={signOut} className="text-xs text-muted hover:text-ink md:hidden">Sign out</button>}
            {!open && <Button variant="primary" onClick={() => toggle(true)}>Ask Copilot</Button>}
          </div>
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
