import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { applyVerdict, previewVerdict } from "@/lib/investigations/runner";
import type { QuickVerdict } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERDICTS: readonly QuickVerdict[] = ["true_positive", "false_positive"];

// POST { subject_key, verdict } returns what would change in Falcon and a hash
// of it. Nothing is stored. The same call with that `hash` is the operator's
// approval: it runs only if the change is still exactly what was shown. The
// server finds the detections itself, so the browser can't name any.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { subject_key?: unknown; verdict?: QuickVerdict; hash?: unknown };
  if (typeof body.subject_key !== "string" || !body.subject_key) return fail("subject_key required");
  if (!body.verdict || !VERDICTS.includes(body.verdict)) return fail("Choose a verdict.");
  try {
    const r =
      typeof body.hash === "string"
        ? await applyVerdict(body.subject_key, body.verdict, body.hash)
        : await previewVerdict(body.subject_key, body.verdict);
    return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
  } catch (err) {
    return serverError(err);
  }
}
