import { NextResponse } from "next/server";
import { fail } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { settleInterrupted } from "@/lib/investigations/runner";
import { getInvestigation } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  settleInterrupted();
  const inv = getInvestigation(getActiveEnvironmentId(), (await params).id);
  return inv ? NextResponse.json({ ok: true, investigation: inv }) : fail("Investigation not found.", 404);
}
