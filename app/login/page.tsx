"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { inputCls } from "@/components/ui";

function LoginForm() {
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Sign-in failed");
      const next = params.get("next");
      // Only same-site relative paths, never an external URL.
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : j.home;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6 shadow-sm">
      <div className="mb-5">
        <div className="text-lg font-semibold">Sponsor Growth Center</div>
        <div className="text-xs text-muted">College fest · Mumbai · sign in to continue</div>
      </div>
      <label className="mb-1 block text-xs font-medium text-muted" htmlFor="u">Username</label>
      <input id="u" className={inputCls} autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
      <label className="mb-1 mt-3 block text-xs font-medium text-muted" htmlFor="p">Password</label>
      <input id="p" type="password" className={inputCls} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <div role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</div>}
      <button type="submit" disabled={busy || !username || !password} className="mt-4 w-full rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50">
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <div className="mt-5 border-t border-line pt-3 text-[11px] leading-relaxed text-muted">
        <div><span className="font-medium text-ink">Admin</span> (growth lead): full access, team dashboard, user management.</div>
        <div className="mt-1"><span className="font-medium text-ink">Team member</span>: personal dashboard; can update only their own deals and tasks.</div>
        <div className="mt-1">Demo accounts: <code>admin</code>, <code>riya</code>, <code>kabir</code>, <code>meera</code>, <code>nisha</code>. Passwords are in the README.</div>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-4">
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
