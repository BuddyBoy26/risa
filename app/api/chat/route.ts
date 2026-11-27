import { json } from "@/lib/api";
import { getDb } from "@/lib/db";
import { runCopilot } from "@/lib/copilot/run";
import { currentUser } from "@/lib/auth/users";
import type { Content } from "@google/genai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { message?: string; history?: Content[]; asOf?: string };
    const message = (body.message ?? "").trim();
    if (!message) return json({ error: "Empty message" }, 400);
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(body.asOf ?? "") ? body.asOf! : "2025-04-20";
    const db = await getDb();
    const me = await currentUser(db);
    if (!me) return json({ error: "Not signed in" }, 401);
    return json(await runCopilot(db, me, { message: message.slice(0, 4000), history: Array.isArray(body.history) ? body.history : [], asOf }));
  } catch (e) {
    const err = e as Error & { status?: number };
    const msg = err.message ?? String(e);
    console.error(e);
    // Rate limit is checked before billing: Google's 429 text also mentions "billing details".
    if (/"code":\s*429|RESOURCE_EXHAUSTED/i.test(msg))
      return json({ error: "Gemini free-tier rate limit reached on both the main and fallback model. Wait about a minute and try again." }, 429);
    if (/prepayment|credits are depleted|"code":\s*402/i.test(msg))
      return json({ error: "The Gemini API key's Google project has no credits (billing/prepay exhausted). Use a key from a free-tier AI Studio project, or add credits in AI Studio." }, 402);
    if (/"code":\s*50[03]|UNAVAILABLE|high demand|overloaded|timed? ?out/i.test(msg))
      return json({ error: "Gemini is overloaded right now (Google-side). The app already retried and tried a lighter model; please try again in a minute." }, 503);
    if (/API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg))
      return json({ error: "The Gemini API key was rejected. Check GEMINI_API_KEY." }, 401);
    if (/not found|is not supported/i.test(msg) && /model/i.test(msg))
      return json({ error: `Gemini model not available: ${process.env.GEMINI_MODEL || "gemini-2.5-flash"}. Set GEMINI_MODEL to a model your key can use.` }, 400);
    return json({ error: msg }, err.status ?? 500);
  }
}
