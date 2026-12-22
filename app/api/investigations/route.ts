import { NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api/respond";
import { startInvestigation } from "@/lib/investigations/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/investigations { subject_key }: start a read-only run. The server
// looks the subject up itself, so the browser can't supply its contents.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { subject_key?: unknown };
  if (typeof body.subject_key !== "string" || !body.subject_key) return fail("subject_key required");
  try {
    const r = await startInvestigation(body.subject_key);
    return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
  } catch (err) {
    return serverError(err);
  }
}
