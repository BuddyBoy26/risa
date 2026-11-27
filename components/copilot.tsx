"use client";
import { useEffect, useRef, useState } from "react";
import { useApp, send } from "./app-context";
import { Button } from "./ui";
import { fmtDate } from "@/lib/format";

interface Proposal { id: string; kind: string; payload: Record<string, unknown>; summary: string; state?: "pending" | "done" | "dismissed" | "error"; result?: string }
interface Trace { name: string; args: Record<string, unknown>; ok: boolean; preview: string }
interface Msg { role: "user" | "assistant" | "error"; text: string; tools?: Trace[]; proposals?: Proposal[]; asOf?: string }

const MEMBER_SUGGESTIONS = [
  "How am I doing vs the rest of the team?",
  "Which of my deals are stalled, and what should I do next?",
  "Which of my confirmed partners still owe cash?",
  "Create a follow-up task for my oldest open deal.",
];
const SUGGESTIONS = [
  "Are we on track for the partnership target? What's the gap?",
  "Which campaigns should we scale, change or stop?",
  "Where is the biggest bottleneck in the funnel?",
  "How much cash have we actually collected?",
  "What changed between 1 March and 31 March?",
];

/** Minimal markdown: **bold**, `code`, bullet/numbered lists, headings, paragraphs. */
function Md({ text }: { text: string }) {
  const inline = (s: string, k: number) => {
    const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return <span key={k}>{parts.map((p, i) => p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith("`") ? <code key={i} className="rounded bg-panel-2 px-1 text-[12px]">{p.slice(1, -1)}</code> : p)}</span>;
  };
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list;
    out.push(L.ordered
      ? <ol key={out.length} className="my-1 list-decimal space-y-0.5 pl-5">{L.items.map((t, i) => <li key={i}>{inline(t, i)}</li>)}</ol>
      : <ul key={out.length} className="my-1 list-disc space-y-0.5 pl-5">{L.items.map((t, i) => <li key={i}>{inline(t, i)}</li>)}</ul>);
    list = null;
  };
  for (const raw of lines) {
    const l = raw.trimEnd();
    const b = /^\s*[-*•]\s+(.*)$/.exec(l), n = /^\s*\d+[.)]\s+(.*)$/.exec(l), h = /^#{1,4}\s+(.*)$/.exec(l);
    if (b || n) {
      const ordered = !!n;
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] }; }
      list.items.push((b ?? n)![1]);
      continue;
    }
    flush();
    if (h) out.push(<p key={out.length} className="mt-2 font-semibold">{inline(h[1], 0)}</p>);
    else if (l.trim()) out.push(<p key={out.length} className="my-1">{inline(l, 0)}</p>);
  }
  flush();
  return <div className="text-sm leading-relaxed">{out}</div>;
}

export function Copilot({ onClose }: { onClose: () => void }) {
  const { asOf, refresh, meta, user, isAdmin } = useApp();
  // Chat is stored per user so switching accounts on one browser never shows someone else's conversation.
  const key = user ? `sgc.chat.${user.username}` : null;
  const loadedKey = useRef<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!key) return;
    let s: { msgs?: Msg[]; history?: unknown[] } | null = null;
    try { localStorage.removeItem("sgc.chat"); s = JSON.parse(localStorage.getItem(key) ?? "null"); } catch {}
    setMsgs(s?.msgs ?? []); setHistory(s?.history ?? []);
    loadedKey.current = key;
  }, [key]);
  useEffect(() => {
    if (!key || loadedKey.current !== key) return;
    try { localStorage.setItem(key, JSON.stringify({ msgs: msgs.slice(-40), history: history.slice(-40) })); } catch {}
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, history, key]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    setMsgs((m) => [...m, { role: "user", text: q, asOf }]);
    const message = notes.length ? `${q}\n\n(App note since your last reply: ${notes.join(" ")})` : q;
    setNotes([]);
    try {
      const r = await send("/api/chat", "POST", { message, history, asOf });
      setHistory(r.history);
      setMsgs((m) => [...m, { role: "assistant", text: r.reply, tools: r.tools, proposals: (r.proposals ?? []).map((p: Proposal) => ({ ...p, state: "pending" })) }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "error", text: e instanceof Error ? e.message : String(e) }]);
    } finally {
      setBusy(false);
    }
  }

  async function act(mi: number, pid: string, confirm: boolean) {
    const p = msgs[mi].proposals?.find((x) => x.id === pid);
    if (!p) return;
    const update = (patch: Partial<Proposal>) => setMsgs((m) => m.map((x, i) => i !== mi ? x : { ...x, proposals: x.proposals?.map((y) => y.id === pid ? { ...y, ...patch } : y) }));
    if (!confirm) {
      update({ state: "dismissed" });
      setNotes((n) => [...n, `User DISMISSED proposal "${p.summary}".`]);
      return;
    }
    try {
      const r = await send("/api/actions/execute", "POST", { kind: p.kind, payload: p.payload });
      const id = r.result?.task_id ? ` (task #${r.result.task_id})` : r.result?.decision_id ? ` (decision #${r.result.decision_id})` : r.result?.receipt_id ? ` (receipt #${r.result.receipt_id})` : "";
      update({ state: "done", result: `Saved${id}` });
      setNotes((n) => [...n, `User CONFIRMED and the app saved: "${p.summary}"${id}.`]);
      refresh();
    } catch (e) {
      update({ state: "error", result: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <aside className="flex h-full flex-col border-l border-line bg-panel">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <div className="text-sm font-semibold">Growth Copilot</div>
          <div className="text-[11px] text-muted">Grounded in live app data · as of {fmtDate(asOf)}</div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" className="px-2 text-xs" onClick={() => { setMsgs([]); setHistory([]); setNotes([]); }}>New chat</Button>
          <Button variant="ghost" className="px-2" onClick={onClose} aria-label="Close copilot">✕</Button>
        </div>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {meta && !meta.copilot_enabled && (
          <div className="rounded-lg bg-warn-soft p-3 text-xs text-warn">GEMINI_API_KEY is not configured on the server, so the Copilot can&apos;t answer yet. Add it to <code>.env.local</code> and restart.</div>
        )}
        {!msgs.length && (
          <div className="space-y-2">
            <p className="text-sm text-muted">Ask about performance, bottlenecks or what to do next. Every number comes from the app&apos;s data, and it asks before changing anything.</p>
            {(isAdmin ? SUGGESTIONS : MEMBER_SUGGESTIONS).map((s) => (
              <button key={s} onClick={() => ask(s)} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-sm hover:bg-panel-2">{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-8" : ""}>
            {m.role === "user" ? (
              <div className="rounded-xl bg-accent-soft px-3 py-2 text-sm">{m.text}</div>
            ) : m.role === "error" ? (
              <div className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{m.text}</div>
            ) : (
              <div className="rounded-xl border border-line px-3 py-2">
                <Md text={m.text} />
                {!!m.tools?.length && (
                  <details className="mt-2 text-[11px] text-muted">
                    <summary className="cursor-pointer">Data used: {[...new Set(m.tools.map((t) => t.name))].join(", ")}</summary>
                    <ul className="mt-1 space-y-1">
                      {m.tools.map((t, k) => (
                        <li key={k} className="break-all rounded bg-panel-2 p-1.5 font-mono">
                          {t.ok ? "✓" : "✗"} {t.name}({JSON.stringify(t.args)}) → {t.preview}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {m.proposals?.map((p) => (
                  <div key={p.id} className="mt-2 rounded-lg border border-accent/40 bg-accent-soft/50 p-2.5">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-accent">Proposed action · needs your OK</div>
                    <div className="mt-0.5 text-sm">{p.summary}</div>
                    {p.state === "pending" ? (
                      <div className="mt-2 flex gap-2">
                        <Button variant="primary" className="px-2.5 py-1 text-xs" onClick={() => act(i, p.id, true)}>Confirm</Button>
                        <Button className="px-2.5 py-1 text-xs" onClick={() => act(i, p.id, false)}>Dismiss</Button>
                      </div>
                    ) : (
                      <div className={`mt-1 text-xs ${p.state === "done" ? "text-good" : p.state === "error" ? "text-bad" : "text-muted"}`}>{p.state === "dismissed" ? "Dismissed" : p.result}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="animate-pulse text-sm text-muted">Analysing the data…</div>}
        <div ref={end} />
      </div>
      <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input); } }}
            rows={2}
            placeholder="Ask the Copilot…"
            className="flex-1 resize-none rounded-lg border border-line bg-panel px-2.5 py-1.5 text-sm outline-none focus:border-accent"
          />
          <Button variant="primary" disabled={busy || !input.trim()} type="submit">Send</Button>
        </div>
      </form>
    </aside>
  );
}
