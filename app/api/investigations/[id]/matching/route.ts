import { NextResponse } from "next/server";
import { fail, ok, serverError } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { applyMatching, previewMatching, settleInterrupted } from "@/lib/investigations/runner";
import { matchingPlan } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// GET: how the last "apply to the matching ones" went. Doesn't call Falcon.
export async function GET(_req: Request, { params }: Params) {
  settleInterrupted();
  const plan = matchingPlan(getActiveEnvironmentId(), (await params).id);
  return ok({ plan: plan && { status: plan.status, title: plan.steps[0]?.title, result: plan.results[0] ?? null } });
}

// POST {} finds the other open detections on the same host, grouped by activity,
// and returns them with a hash. POST { hash, picks } is the operator's approval
// of the groups at those positions in that list. The browser never names a
// detection.
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { hash?: unknown; picks?: unknown };
  try {
    const r = typeof body.hash === "string" ? applyMatching(id, body.hash, body.picks) : await previewMatching(id);
    return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
  } catch (err) {
    return serverError(err);
  }
}
