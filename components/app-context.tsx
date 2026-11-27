"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface Meta {
  db: "neon" | "pglite";
  copilot_enabled: boolean;
  history_start: string;
  history_end: string;
  event: { event_name: string; event_starts_at: string; event_ends_at: string };
  owners: { owner_id: string; owner_name: string }[];
  campaigns: { id: string; name: string; channel: string; owner_name: string; objective: string; audience: string }[];
  budgets: { sponsor_campaign_id: string; budget_inr: number; cost_basis: string; source: string }[];
  opportunities: { id: string; brand_name: string; brand_id: string }[];
  rule_text: string[];
  stage_win_prob: Record<string, number>;
}

interface Ctx {
  asOf: string;
  setAsOf: (d: string) => void;
  meta: Meta | null;
  version: number;
  /** Call after any write so every view (and the Copilot) re-reads the data. */
  refresh: () => void;
  ownerName: (id: string | null | undefined) => string;
}

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [asOf, setAsOfState] = useState<string>("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    fetch("/api/meta").then((r) => r.json()).then((m: Meta) => {
      setMeta(m);
      let saved: string | null = null;
      try { saved = localStorage.getItem("sgc.asOf"); } catch {}
      setAsOfState((cur) => cur || (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved) ? saved : m.history_end));
    });
  }, [version]);

  const setAsOf = useCallback((d: string) => {
    setAsOfState(d);
    try { localStorage.setItem("sgc.asOf", d); } catch {}
  }, []);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const ownerName = useCallback((id: string | null | undefined) => meta?.owners.find((o) => o.owner_id === id)?.owner_name ?? (id ? id : "Unassigned"), [meta]);

  return <AppCtx.Provider value={{ asOf, setAsOf, meta, version, refresh, ownerName }}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}

/** Fetch JSON that depends on the selected date and the data version; re-fetches after any write. */
export function useData<T>(url: (asOf: string) => string | null) {
  const { asOf, version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const target = asOf ? url(asOf) : null;
  useEffect(() => {
    if (!target) return;
    let live = true;
    fetch(target).then(async (r) => {
      const j = await r.json();
      if (!live) return;
      if (!r.ok) setError(j.error ?? "Request failed");
      else { setData(j); setError(null); }
    }).catch((e) => live && setError(String(e)));
    return () => { live = false; };
  }, [target, version]);
  return { data, error };
}

export async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const issues = j.issues ? ": " + j.issues.map((i: { path: string[]; message: string }) => `${i.path.join(".")} ${i.message}`).join("; ") : "";
    throw new Error((j.error ?? `HTTP ${r.status}`) + issues);
  }
  return j;
}
