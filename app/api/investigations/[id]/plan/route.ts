import { fail, ok } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { startPlan } from "@/lib/investigations/runner";
import { decide, getInvestigation } from "@/lib/investigations/store";
import type { Verdict } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { plan_id, hash, step_ids }: the operator's approval. This is the
// approval gate for plans. `hash` covers every step's tool and arguments, so
// what runs is what was on screen, and a plan can only be claimed once.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { plan_id?: unknown; hash?: unknown; step_ids?: unknown };
  const stepIds = Array.isArray(body.step_ids) ? body.step_ids.filter((s): s is string => typeof s === "string") : [];
  if (typeof body.plan_id !== "string" || typeof body.hash !== "string" || stepIds.length === 0) {
    return fail("Choose at least one step.");
  }
  const envId = getActiveEnvironmentId();
  const inv = getInvestigation(envId, id);
  if (!inv) return fail("Investigation not found.", 404);
  if (!startPlan(envId, id, body.plan_id, body.hash, stepIds)) {
    return fail("This plan changed, expired or already ran. Reload to see its current state.", 409);
  }
  // Approving the step that records a verdict is also the operator's decision.
  const resolve = inv.plan?.steps.find((s) => s.kind === "resolve_detections" && stepIds.includes(s.id));
  const tag = (resolve?.args.add_tags as Verdict[] | undefined)?.[0];
  if (tag && inv.decision !== tag) decide(id, envId, tag, "", null);
  return ok();
}
