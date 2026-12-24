import { fail, ok, scopePending, serverError } from "@/lib/api/respond";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { aggregateDetections } from "@/lib/mcp/aggregate";
import { toHours } from "@/lib/scorecard/daily";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PERIODS = [30, 90];

// GET ?days=30|90: new endpoint detections per hour by severity, whatever
// became of them since. Falcon counts them, so nothing is capped.
export async function GET(request: Request) {
  const days = Number(new URL(request.url).searchParams.get("days") ?? 30);
  if (!PERIODS.includes(days)) return fail("Choose 30 or 90 days.");
  const since = new Date(Date.now() - (days + 1) * 86_400_000).toISOString();
  try {
    const a = await withFalconMcpClient((client) =>
      aggregateDetections(client, {
        field: "created_timestamp",
        type: "date_histogram",
        interval: "hour",
        filter: `product:'epp'+created_timestamp:>'${since}'`,
        sub_aggregates: [{ type: "terms", field: "severity_name", name: "severity", size: 10 }],
      }),
    );
    if (!a.ok) return fail(a.error, 502);
    if (a.scope_pending) return scopePending();
    return ok({ hours: toHours(a.buckets) });
  } catch (e) {
    return serverError(e);
  }
}
