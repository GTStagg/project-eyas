import { fail, ok } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { stopInvestigation } from "@/lib/investigations/runner";
import { getInvestigation } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const inv = getInvestigation(getActiveEnvironmentId(), id);
  if (!inv) return fail("Investigation not found.", 404);
  return inv.status === "running" && stopInvestigation(id) ? ok() : fail("It isn't running.", 409);
}
