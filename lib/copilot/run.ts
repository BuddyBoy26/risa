import { GoogleGenAI, type Content, type Part } from "@google/genai";
import type { Db } from "../db";
import { toolsFor, makeToolCtx, runTool, type Proposal } from "./tools";
import type { Me } from "../auth/users";
import { istDate } from "../metrics";

export const DEFAULT_MODEL = "gemini-2.5-flash";
const MAX_STEPS = 10;
const MAX_HISTORY = 40;
/** Used when the main model is rate-limited (429, separate free-tier quota) or stays overloaded (503). */
const FALLBACK_MODEL = "gemini-flash-lite-latest";

const errText = (e: unknown) => String((e as Error)?.message ?? e);
const isRateLimited = (e: unknown) => /"code":s*429|RESOURCE_EXHAUSTED/i.test(errText(e));
const isOverloaded = (e: unknown) => /"code":s*50[03]|UNAVAILABLE|high demand|overloaded|timed? ?out|abort/i.test(errText(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type GenReq = Parameters<GoogleGenAI["models"]["generateContent"]>[0];

/**
 * Overload (503): retry with backoff, then fall back. Rate limit (429): fall back immediately,
 * since waiting out a per-minute quota would exceed the request budget. Returns the model that answered.
 */
async function generateWithRetry(ai: GoogleGenAI, req: GenReq) {
  for (const wait of [0, 1500, 4000]) {
    if (wait) await sleep(wait);
    try { return { res: await ai.models.generateContent(req), model: req.model }; }
    catch (e) {
      if (req.model === FALLBACK_MODEL || !(isOverloaded(e) || isRateLimited(e))) throw e;
      if (isRateLimited(e)) break;
    }
  }
  return { res: await ai.models.generateContent({ ...req, model: FALLBACK_MODEL }), model: FALLBACK_MODEL };
}

export interface ToolTrace { name: string; args: Record<string, unknown>; ok: boolean; preview: string }
export interface CopilotResult { reply: string; history: Content[]; tools: ToolTrace[]; proposals: Proposal[]; model: string }

function userSection(me: Me, ds: Awaited<ReturnType<typeof makeToolCtx>>["ds"]) {
  if (me.role === "admin") return `SIGNED-IN USER
- ${me.display_name} (username ${me.username}), role ADMIN (growth lead). Can change anything: any deal, task, cash receipt, budgets and the decision log.`;
  const o = ds.owners.find((x) => x.owner_id === me.owner_id);
  return `SIGNED-IN USER
- ${me.display_name} (username ${me.username}), role TEAM MEMBER, linked to owner ${me.owner_id}${o ? ` = ${o.owner_name}` : ""}.
- "My/I/mine" means owner ${me.owner_id}: filter tools by owner ${me.owner_id} for questions about their deals, brands, tasks or performance.
- They can read all team data, but can only change THEIR OWN deals (stage, cash) and tasks, and can only assign tasks to themselves.
  They cannot record campaign decisions or edit budgets (admin only). If they ask for something outside their permissions,
  say so and offer an allowed alternative (e.g. a task for themselves to raise it with the admin).`;
}

function systemPrompt(me: Me, asOf: string, ds: Awaited<ReturnType<typeof makeToolCtx>>["ds"]) {
  return `You are the Growth Analyst & Copilot inside the "Sponsor Growth Center" for a college festival's sponsorship team (Challenge B: maximise sponsorship cash collected). The team works from Mumbai.

DATA CONTEXT
- Source dataset: ${ds.event.event_name} (fictional/synthetic), event ${istDate(ds.event.event_starts_at)} to ${istDate(ds.event.event_ends_at)}, records ${istDate(ds.event.history_start)} to ${istDate(ds.event.history_end)}, currency INR.
- The user has selected the snapshot date ${asOf} (end of day, Asia/Kolkata). Use it unless the user asks about another date.
- Owners: ${ds.owners.map((o) => `${o.owner_id}=${o.owner_name}`).join(", ")}.
- Sponsor campaigns: ${ds.campaigns.map((c) => `${c.sponsor_campaign_id}=${c.campaign_name} (${c.channel})`).join("; ")}.
- Data changes while you work (users edit stages, tasks, cash). Always call tools for current numbers; never reuse numbers from memory or earlier turns if the question needs fresh data.

${userSection(me, ds)}

HARD RULES
1. Every number you state must come from a tool result in this conversation. Use the calculate tool for any arithmetic beyond reading a value. Never invent or estimate numbers silently.
2. Separate EVIDENCE (tool data) from ASSUMPTIONS (e.g. the projection's stage win probabilities, SIMULATED budgets/spend) and say which is which.
3. Business rules: a reply is not qualification; qualification is not a confirmed partnership; "confirmed value" is a reported amount and is NOT cash collected. Cash collected only comes from receipts logged in the app. Activations show association, not causal attendee uplift. Campaign attribution is observational.
4. If the data cannot answer (e.g. loss reasons, bank receipts, causal impact, sponsor satisfaction, anything not in the tables), say so plainly, say what data would be needed, and then GIVE the closest answer the data does support by calling a tool (e.g. no loss reasons -> show which lost/withdrawn deals, their campaign, last stage and days in stage; no bank receipts -> show confirmed value and what is logged). Do not guess.
5. If a question is ambiguous (which date, which campaign), state the assumption you made in one short line, or ask if the answer would differ materially.
6. Actions: to create/update tasks, move deal stages, log cash or record decisions, call the matching propose_* tool. Proposals are shown to the user with Confirm buttons; they are NOT saved until the user confirms. Never claim an action was done. When you recommend actions, offer to create them as tasks (with owner and due date).
7. Recommendations must cite the specific metric and threshold behind them (the scale/change/stop rules are in get_definitions_and_rules / compare_campaigns).
8. Stay on this product's data. For general marketing questions, answer briefly and tie back to what the data shows.

STYLE
- Lead with the direct answer in 1-2 sentences, then short bullets with the supporting numbers.
- Format money in Indian style (₹22.4 L = 22,40,000; 1 L = 100,000). Show percentages with one decimal.
- End data answers with a compact line "Data: <tools used>, as of <date>" so users can verify.
- Keep it under ~200 words unless the user asks for depth.`;
}

/** Keep the most recent turns, starting at a user text message so function call/response pairs stay intact. */
function trimHistory(h: Content[]) {
  if (h.length <= MAX_HISTORY) return h;
  let i = h.length - MAX_HISTORY;
  while (i < h.length && !(h[i].role === "user" && h[i].parts?.some((p) => typeof p.text === "string"))) i++;
  return h.slice(i);
}

export async function runCopilot(db: Db, me: Me, opts: { message: string; history: Content[]; asOf: string }): Promise<CopilotResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error("GEMINI_API_KEY is not set. Add it to .env.local (local) or the Vercel project settings."), { status: 503 });
  let model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey: key, apiVersion: "v1beta", httpOptions: { timeout: 25_000 } }); // *-latest aliases and function calling live on v1beta
  const ctx = await makeToolCtx(db, me, opts.asOf);
  const tools = toolsFor(me);
  const contents: Content[] = [...trimHistory(opts.history ?? []), { role: "user", parts: [{ text: opts.message }] }];
  const traces: ToolTrace[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const gen = await generateWithRetry(ai, {
      model,
      contents,
      config: {
        systemInstruction: systemPrompt(me, opts.asOf, ctx.ds),
        tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
        temperature: 0.2,
      },
    });
    const res = gen.res;
    model = gen.model; // stay on the fallback for the rest of this answer once the main model is limited
    const modelContent = res.candidates?.[0]?.content;
    const calls = res.functionCalls ?? [];
    if (modelContent) contents.push({ role: "model", parts: modelContent.parts ?? [] });
    if (!calls.length) {
      const reply = (res.text ?? "").trim() || "I couldn't produce an answer for that. Could you rephrase?";
      return { reply, history: contents, tools: traces, proposals: ctx.proposals, model };
    }
    const responses: Part[] = [];
    for (const call of calls) {
      const name = call.name ?? "";
      const args = (call.args ?? {}) as Record<string, unknown>;
      const out = await runTool(name, args, ctx);
      const ok = !(out && typeof out === "object" && "error" in (out as object));
      const text = JSON.stringify(out);
      traces.push({ name, args, ok, preview: text.length > 400 ? text.slice(0, 400) + "…" : text });
      responses.push({ functionResponse: { id: call.id, name, response: { result: out } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return {
    reply: "I stopped after too many analysis steps without reaching an answer. Try a narrower question.",
    history: contents, tools: traces, proposals: ctx.proposals, model,
  };
}
