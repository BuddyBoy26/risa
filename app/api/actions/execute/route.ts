import { handle } from "@/lib/api";
import { executeAction, ACTION_KINDS, type ActionKind } from "@/lib/actions";
/** Executes a Copilot-proposed action. Called only when the user clicks Confirm. */
export const POST = handle(async (db, me, req: Request) => {
  const { kind, payload } = (await req.json()) as { kind: ActionKind; payload: Record<string, unknown> };
  if (!ACTION_KINDS.includes(kind)) throw new Error(`Unknown action kind: ${kind}`);
  return { ok: true, result: await executeAction(db, me, kind, payload) };
});
