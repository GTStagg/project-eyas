import { fail, ok, serverError } from "@/lib/api/respond";
import { snoozeSubject } from "@/lib/investigations/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MS = 31 * 24 * 60 * 60 * 1000;

// POST { subject_key, until }: hide a row on Today until a time (ms), or bring
// it back with until: null. Stored in Eyas only.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { subject_key?: unknown; until?: unknown };
  if (typeof body.subject_key !== "string" || !body.subject_key) return fail("subject_key required");
  const { until } = body;
  if (until !== null && (typeof until !== "number" || !(until > Date.now()) || until > Date.now() + MAX_MS)) {
    return fail("Choose a time within the next month.");
  }
  try {
    const r = await snoozeSubject(body.subject_key, until);
    return r.ok ? ok() : fail(r.error, r.status);
  } catch (err) {
    return serverError(err);
  }
}
