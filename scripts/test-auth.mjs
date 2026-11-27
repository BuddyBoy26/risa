// Permission test suite (44 checks) against a RUNNING app at http://localhost:3000. It RESETS the data and
// creates throwaway users. Run: npm run demo (or dev) in one terminal, then: node scripts/test-auth.mjs
// Permission tests against the local dev server, using the project's seeded demo accounts.
const U1 = "intern" + Date.now().toString(36).slice(-5);
const B = "http://localhost:3000";
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`); };

async function req(path, { method = "GET", body, cookie, redirect = "manual" } = {}) {
  const r = await fetch(B + path, { method, redirect, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j, headers: r.headers };
}
async function login(username, password) {
  const r = await fetch(B + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
  const set = r.headers.get("set-cookie") ?? "";
  return { status: r.status, cookie: set.split(";")[0], j: await r.json() };
}

// --- signed out ---
check("signed-out API -> 401", (await req("/api/snapshot")).status === 401);
const page = await req("/pipeline");
check("signed-out page -> redirect to /login", [307, 308].includes(page.status) && page.headers.get("location")?.includes("/login?next=%2Fpipeline"), page.headers.get("location"));
check("login page public", (await req("/login")).status === 200);
check("wrong password -> 401", (await login("admin", "nope-wrong")).status === 401);

const admin = await login("admin", "admin123");
check("admin login", admin.status === 200 && admin.j.home === "/", JSON.stringify(admin.j));
const A = admin.cookie;
await req("/api/admin/reset", { method: "POST", cookie: A });

const meera = await login("Meera", "team123"); // case-insensitive username
check("member login -> home /me", meera.status === 200 && meera.j.home === "/me", JSON.stringify(meera.j));
const M = meera.cookie;

// tampered cookie
const [b, sig] = M.split("=")[1].split(".");
const forged = JSON.parse(Buffer.from(b, "base64url").toString()); forged.r = "admin"; forged.uid = 1;
check("forged cookie rejected", (await req("/api/meta", { cookie: `sgc_session=${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}` })).status === 401);

// --- member identity & dashboards ---
const meta = await req("/api/meta", { cookie: M });
check("member meta.user", meta.j.user?.role === "member" && meta.j.user.owner_id === "T03", JSON.stringify(meta.j.user));
const me = await req("/api/me?asOf=2025-04-20", { cookie: M });
check("member /api/me is own", me.status === 200 && me.j.owner.owner_id === "T03", `${me.j.owner?.owner_name}, confirmed ${me.j.kpis?.confirmed}`);
check("member can't view other's dashboard", (await req("/api/me?owner=T01", { cookie: M })).j.owner.owner_id === "T03");
const adminMe = await req("/api/me?owner=T01", { cookie: A });
check("admin can view T01 dashboard", adminMe.j.owner?.owner_id === "T01", adminMe.j.owner?.owner_name);
check("member admin API -> 403", (await req("/api/admin/activity", { cookie: M })).status === 403);

// --- admin-only writes ---
check("member decision -> 403", (await req("/api/decisions", { method: "POST", cookie: M, body: { decision: "stop", decided_on: "2025-04-20" } })).status === 403);
check("member budget -> 403", (await req("/api/budgets", { method: "POST", cookie: M, body: { sponsor_campaign_id: "SC01", budget_inr: 1 } })).status === 403);
check("member reset -> 403", (await req("/api/admin/reset", { method: "POST", cookie: M })).status === 403);
check("member users list -> 403", (await req("/api/admin/users", { cookie: M })).status === 403);
check("member execute log_decision -> 403", (await req("/api/actions/execute", { method: "POST", cookie: M, body: { kind: "log_decision", payload: { decision: "stop", decided_on: "2025-04-20" } } })).status === 403);

// --- deal ownership ---
const snap = await req("/api/snapshot?asOf=2025-04-20", { cookie: M });
const myOpen = snap.j.pipeline.deals.find((d) => d.owner_id === "T03" && ["prospecting", "contacted", "proposal_sent", "negotiating"].includes(d.stage));
const otherOpen = snap.j.pipeline.deals.find((d) => d.owner_id !== "T03" && ["prospecting", "contacted", "proposal_sent", "negotiating"].includes(d.stage));
const myConf = snap.j.pipeline.deals.find((d) => d.owner_id === "T03" && d.stage === "partner_confirmed");
const otherConf = snap.j.pipeline.deals.find((d) => d.owner_id !== "T03" && d.stage === "partner_confirmed");
const st1 = await req("/api/opportunities/stage", { method: "POST", cookie: M, body: { opportunity_id: myOpen.opportunity_id, stage: "negotiating", effective_date: "2025-04-20" } });
check(`member moves OWN deal ${myOpen.opportunity_id}`, st1.status === 200, String(st1.status) + " " + (st1.j?.error ?? ""));
const st2 = await req("/api/opportunities/stage", { method: "POST", cookie: M, body: { opportunity_id: otherOpen.opportunity_id, stage: "lost", effective_date: "2025-04-20" } });
check(`member moves OTHER's deal ${otherOpen.opportunity_id} -> 403`, st2.status === 403, st2.j?.error);
const c1 = myConf && await req("/api/cash", { method: "POST", cookie: M, body: { opportunity_id: myConf.opportunity_id, amount_inr: 10000, received_on: "2025-04-18" } });
check("member logs cash on OWN confirmed deal", !myConf || c1.status === 200, myConf ? String(c1.status) : "no confirmed T03 deal");
check("member logs cash on OTHER's deal -> 403", (await req("/api/cash", { method: "POST", cookie: M, body: { opportunity_id: otherConf.opportunity_id, amount_inr: 5000, received_on: "2025-04-18" } })).status === 403);
const ac = await req("/api/cash", { method: "POST", cookie: A, body: { opportunity_id: otherConf.opportunity_id, amount_inr: 5000, received_on: "2025-04-18" } });
check("admin logs cash on any deal", ac.status === 200);
check("member can't remove admin-logged cash on other's deal", (await req(`/api/cash?id=${ac.j.receipt_id}`, { method: "DELETE", cookie: M })).status === 403);

// --- tasks ---
const t1 = await req("/api/tasks", { method: "POST", cookie: M, body: { title: "Chase my confirmed partners for invoices" } });
check("member task defaults to self", t1.status === 200 && t1.j.owner_id === "T03" && t1.j.created_by === "meera", JSON.stringify({ o: t1.j.owner_id, by: t1.j.created_by }));
check("member assigns task to T01 -> 403", (await req("/api/tasks", { method: "POST", cookie: M, body: { title: "Do this for me", owner_id: "T01" } })).status === 403);
const tasks = (await req("/api/tasks", { cookie: M })).j;
const others = tasks.find((t) => t.owner_id !== "T03");
check("member edits OTHER's task -> 403", (await req(`/api/tasks/${others.task_id}`, { method: "PATCH", cookie: M, body: { status: "done" } })).status === 403);
check("member deletes OTHER's task -> 403", (await req(`/api/tasks/${others.task_id}`, { method: "DELETE", cookie: M })).status === 403);
check("member edits OWN task", (await req(`/api/tasks/${t1.j.task_id}`, { method: "PATCH", cookie: M, body: { status: "in_progress" } })).status === 200);
check("member reassigns OWN task to T01 -> 403", (await req(`/api/tasks/${t1.j.task_id}`, { method: "PATCH", cookie: M, body: { owner_id: "T01" } })).status === 403);
check("admin edits any task", (await req(`/api/tasks/${others.task_id}`, { method: "PATCH", cookie: A, body: { status: "in_progress" } })).status === 200);

// --- user management ---
const nu = await req("/api/admin/users", { method: "POST", cookie: A, body: { username: U1, display_name: "Intern One", password: "intern-pass-1", role: "member", owner_id: "T02" } });
check("admin creates user", nu.status === 200, JSON.stringify(nu.j));
check("member without owner rejected", (await req("/api/admin/users", { method: "POST", cookie: A, body: { username: U1 + "x", display_name: "Intern Two", password: "intern-pass-2", role: "member" } })).status === 400);
check("duplicate username rejected", (await req("/api/admin/users", { method: "POST", cookie: A, body: { username: U1.toUpperCase(), display_name: "Intern Dup", password: "intern-pass-1", role: "member", owner_id: "T02" } })).status === 409);
const internLogin = await login(U1, "intern-pass-1");
check("new user can log in", internLogin.status === 200);
await req(`/api/admin/users/${nu.j.user_id}`, { method: "PATCH", cookie: A, body: { active: false } });
check("deactivated user's existing session is cut off", (await req("/api/meta", { cookie: internLogin.cookie })).status === 401);
check("deactivated user can't log in", (await login(U1, "intern-pass-1")).status === 401);
const adminId = (await req("/api/meta", { cookie: A })).j.user.user_id;
check("admin can't deactivate self", (await req(`/api/admin/users/${adminId}`, { method: "PATCH", cookie: A, body: { active: false } })).status === 400);
// role change applies immediately
const kabir = await login("kabir", "team123");
const kabirId = (await req("/api/meta", { cookie: kabir.cookie })).j.user.user_id;
await req(`/api/admin/users/${kabirId}`, { method: "PATCH", cookie: A, body: { role: "admin" } });
check("promotion applies to live session", (await req("/api/admin/users", { cookie: kabir.cookie })).status === 200);
await req(`/api/admin/users/${kabirId}`, { method: "PATCH", cookie: A, body: { role: "member" } });
check("demotion applies to live session", (await req("/api/admin/users", { cookie: kabir.cookie })).status === 403);

// --- own password ---
check("wrong current password rejected", (await req("/api/auth/password", { method: "POST", cookie: M, body: { current: "x", next: "newpass-123" } })).status === 400);
check("too-short new password rejected", (await req("/api/auth/password", { method: "POST", cookie: M, body: { current: "team123", next: "short" } })).status === 400);

// --- audit trail ---
const act = await req("/api/admin/activity", { cookie: A });
const actors = new Set(act.j.map((a) => a.actor));
check("activity records actors", actors.has("meera") && actors.has("admin"), JSON.stringify(act.j.slice(0, 4)));

// --- reset keeps accounts ---
await req("/api/admin/reset", { method: "POST", cookie: A });
check("reset keeps accounts", (await login("meera", "team123")).status === 200 && (await req("/api/admin/users", { cookie: A })).j.some((u) => u.username === U1));

// --- logout ---
const lo = await fetch(B + "/api/auth/logout", { method: "POST", headers: { cookie: M } });
check("logout clears cookie", /sgc_session=;/.test(lo.headers.get("set-cookie") ?? ""));

console.log(`\n${pass} passed, ${fail} failed`);
