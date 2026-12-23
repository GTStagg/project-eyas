import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { parseHostRef } from "@/lib/hosts/host-ref";
import { applyChoice, loadTimeline, previewChoice } from "@/lib/investigations/runner";
import type { QuickVerdict } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERDICTS: readonly QuickVerdict[] = ["true_positive", "false_positive"];

// POST { aid } reads a host's open detections and returns when each happened,
// with a token for the list. POST { token, verdict, from, to, kinds } returns
// what that verdict would change on the chosen part, with a hash. Neither
// stores anything. POST { hash, picks } is the operator's approval of the
// activities at those positions. The browser never names a detection.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (typeof body.hash === "string") {
      const r = applyChoice(body.hash, body.picks);
      return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
    }
    if (typeof body.token === "string") {
      const verdict = VERDICTS.find((v) => v === body.verdict);
      if (!verdict) return fail("Choose a verdict.");
      const r = previewChoice(body.token, verdict, body);
      return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
    }
    const ref = parseHostRef(typeof body.aid === "string" ? body.aid : null);
    if (!ref || !("aid" in ref)) return fail("A sensor id is required.");
    const r = await loadTimeline(ref.aid);
    return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
  } catch (err) {
    return serverError(err);
  }
}
