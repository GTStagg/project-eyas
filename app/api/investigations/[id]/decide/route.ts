import { fail, ok } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { compilePlan } from "@/lib/investigations/plan";
import { decide, getInvestigation, isApplying } from "@/lib/investigations/store";
import type { Verdict } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERDICTS: readonly Verdict[] = ["true_positive", "false_positive", "inconclusive"];

// POST { verdict, note? }: record the operator's verdict in Eyas. This changes
// nothing in Falcon. When it differs from what the current plan was built for,
// the plan is replaced by one for the operator's verdict, which still needs
// its own approval.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { verdict?: Verdict; note?: unknown };
  if (!body.verdict || !VERDICTS.includes(body.verdict)) return fail("Choose a verdict.");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const envId = getActiveEnvironmentId();
  const inv = getInvestigation(envId, id);
  if (!inv) return fail("Investigation not found.", 404);
  if (inv.status === "running") return fail("The investigation is still running.", 409);
  if (isApplying(envId, inv.subjectKey)) return fail("The approved plan is still running.", 409);

  const current = inv.decision ?? inv.report?.verdict ?? null;
  const steps =
    body.verdict === current
      ? null
      : compilePlan({
          investigationId: id,
          subject: inv.subject,
          host: inv.host,
          verdict: body.verdict,
          covers: inv.report?.covers.length ? inv.report.covers : inv.subject.detections.map((d) => d.label),
          // Back to the agent's own verdict: its full plan applies again.
          actions:
            inv.report && inv.report.verdict === body.verdict
              ? inv.report.actions
              : [{ kind: "resolve_detections", why: "Records the verdict you chose." }],
        });
  decide(id, envId, body.verdict, note, steps);
  return ok();
}
