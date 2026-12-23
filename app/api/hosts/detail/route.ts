import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { listRunsForHost, recordBasenameFor } from "@/lib/chat/ir-run-record";
import { deriveDisposition, extractOutcome } from "@/lib/chat/ir-run-analysis";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { fetchHost, fetchHostDetections, fetchHostVulnerabilities } from "@/lib/hosts/detail";
import { parseHostRef } from "@/lib/hosts/host-ref";
import { settleInterrupted } from "@/lib/investigations/runner";
import { listForSubject } from "@/lib/investigations/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/hosts/detail?host=<name or id>&part=host|detections|vulnerabilities|history
// One part per call, so the page fills in as each arrives. Everything but
// `part=host` needs the sensor id. Read-only; `history` never calls Falcon.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const ref = parseHostRef(q.get("host"));
  const part = q.get("part");
  if (!ref) return fail("That isn't a hostname Eyas can look up.");
  try {
    if (part === "host") return NextResponse.json(await fetchHost(ref));
    if (!("aid" in ref)) return fail("A sensor id is required.");
    if (part === "detections") return NextResponse.json(await fetchHostDetections(ref.aid));
    if (part === "vulnerabilities") return NextResponse.json(await fetchHostVulnerabilities(ref.aid));
    if (part === "history") {
      settleInterrupted();
      const envId = getActiveEnvironmentId();
      const runs = await listRunsForHost(envId, ref.aid);
      return NextResponse.json({
        ok: true,
        investigations: listForSubject(envId, `host:${ref.aid}`),
        responses: runs.map((r) => ({
          href: `/ir-runs/${encodeURIComponent(recordBasenameFor(r.aid, r.startedAt))}`,
          startedAt: r.startedAt,
          outcome: deriveDisposition(r, extractOutcome(r)),
        })),
      });
    }
    return fail("Unknown part.");
  } catch (err) {
    return serverError(err);
  }
}
