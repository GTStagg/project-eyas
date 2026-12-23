import { NextResponse } from "next/server";
import { listAllPending } from "@/lib/chat/approvals";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { activeSnoozes } from "@/lib/investigations/snooze";
import { listUndecided } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/needs-you: everything waiting for the operator, from what Eyas
// already knows. Every open page polls this, so it never calls Falcon.
export async function GET() {
  const envId = getActiveEnvironmentId();
  const later = activeSnoozes(envId);
  return NextResponse.json({
    ok: true,
    approvals: listAllPending(),
    decisions: listUndecided(envId).filter((d) => !later.has(d.subjectKey)),
  });
}
