import { fail, ok, serverError } from "@/lib/api/respond";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { setDailyRecord } from "@/lib/config/store";
import { recordNow, recordStatus } from "@/lib/posture/daily";
import { getRecords } from "@/lib/posture/trend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_DAYS = 365;

// GET ?days=90: the recorded days and whether recording is on. Reads Eyas's
// own database only.
export async function GET(request: Request) {
  const days = Math.min(MAX_DAYS, Math.max(1, Math.trunc(Number(new URL(request.url).searchParams.get("days"))) || 90));
  try {
    const envId = getActiveEnvironmentId();
    return ok({ records: getRecords(envId, Date.now() - (days + 1) * 86_400_000), status: recordStatus(envId) });
  } catch (e) {
    return serverError(e, 500);
  }
}

// POST { daily: boolean } turns the daily record on or off.
// POST { now: true } records today's numbers. Reads counts from Falcon and
// changes nothing there.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { daily?: unknown; now?: unknown };
  try {
    if (typeof body.daily === "boolean") {
      setDailyRecord(body.daily);
      return ok({ status: recordStatus(getActiveEnvironmentId()) });
    }
    if (body.now !== true) return fail("Nothing to do.");
    const r = await recordNow();
    return r.ok ? ok({ status: recordStatus(r.envId) }) : fail(r.error ?? "It couldn't be recorded.", 502);
  } catch (e) {
    return serverError(e, 500);
  }
}
