import { ok, serverError } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { loadDecisions } from "@/lib/decisions/load";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET ?days=30: what was proposed, decided and done. Reads Eyas's own records
// only, so it works without Falcon. days=0 is everything.
export async function GET(request: Request) {
  const days = Number(new URL(request.url).searchParams.get("days") ?? 30);
  const since = Number.isFinite(days) && days > 0 ? Date.now() - Math.min(days, 3650) * 86_400_000 : 0;
  try {
    return ok({ ...(await loadDecisions(getActiveEnvironmentId(), since)) });
  } catch (e) {
    return serverError(e, 500);
  }
}
