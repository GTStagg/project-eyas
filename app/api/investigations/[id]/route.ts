import { NextResponse } from "next/server";
import { fail } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { meaningsFor } from "@/lib/investigations/meaning";
import { settleInterrupted } from "@/lib/investigations/runner";
import { getInvestigation } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  settleInterrupted();
  const envId = getActiveEnvironmentId();
  const inv = getInvestigation(envId, (await params).id);
  return inv
    ? NextResponse.json({ ok: true, investigation: inv, meanings: meaningsFor(envId, inv.subject.detections.map((d) => d.name)) })
    : fail("Investigation not found.", 404);
}
