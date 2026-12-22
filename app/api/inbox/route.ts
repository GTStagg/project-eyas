import { NextResponse } from "next/server";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { loadOpenWork, settleInterrupted, type OpenWork } from "@/lib/investigations/runner";
import { latestBySubject, trackRecord } from "@/lib/investigations/store";
import { relatedCampaign } from "@/lib/investigations/subjects";
import type { InboxItem } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/inbox: open detections grouped by host or identity, each with its
// latest investigation. Read-only. `?local=1` skips Falcon and returns only
// stored investigations, which is what the page polls while a run is going.
export async function GET(request: Request) {
  settleInterrupted();
  const localOnly = new URL(request.url).searchParams.get("local") === "1";
  let work: OpenWork = { subjects: [], campaigns: [], contained: 0 };
  let sourceError: string | null = null;
  if (!localOnly) {
    try {
      work = await loadOpenWork();
    } catch (err) {
      sourceError = err instanceof Error ? err.message : String(err);
    }
  }
  const envId = getActiveEnvironmentId();
  const stored = latestBySubject(envId);
  const byKey = new Map(stored.map((s) => [s.summary.subjectKey, s]));
  const items: InboxItem[] = work.subjects.map((subject) => {
    const hit = byKey.get(subject.key);
    byKey.delete(subject.key);
    const known = new Set(hit?.subject.detections.map((d) => d.id));
    return {
      subject,
      related: relatedCampaign(subject, work.campaigns),
      investigation: hit?.summary ?? null,
      newSince: hit ? subject.detections.filter((d) => !known.has(d.id)).length : 0,
    };
  });
  // Investigations whose detections are no longer open still belong here.
  for (const s of byKey.values()) items.push({ subject: s.subject, investigation: s.summary, newSince: 0 });
  return NextResponse.json({ ok: true, items, track: trackRecord(envId), contained: work.contained, sourceError });
}
