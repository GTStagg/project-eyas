import { NextResponse } from "next/server";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { loadOpenWork, settleInterrupted, type OpenWork } from "@/lib/investigations/runner";
import { meaningsFor } from "@/lib/investigations/meaning";
import { activeSnoozes, clearSnooze, snoozedUntil } from "@/lib/investigations/snooze";
import { latestBySubject, trackRecord } from "@/lib/investigations/store";
import { hasLeftover, relatedCampaign } from "@/lib/investigations/subjects";
import type { InboxItem } from "@/lib/investigations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/inbox: open detections grouped by host or identity, each with its
// latest investigation. Read-only. `?local=1` skips Falcon and returns only
// stored investigations, which is what the page polls while a run is going.
export async function GET(request: Request) {
  settleInterrupted();
  const localOnly = new URL(request.url).searchParams.get("local") === "1";
  let work: OpenWork = { subjects: [], campaigns: [], contained: 0, open: 0, elsewhere: 0, confirmedMissed: 0 };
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
  const snoozes = activeSnoozes(envId);
  const items: InboxItem[] = work.subjects.map((subject) => {
    const hit = byKey.get(subject.key);
    byKey.delete(subject.key);
    const known = new Set(hit?.subject.detections.map((d) => d.id));
    const unseen = hit ? subject.detections.filter((d) => !known.has(d.id) && !d.recorded) : [];
    const isNew = (d: { createdAt?: string }) => Date.parse(d.createdAt ?? "") > (hit?.summary.createdAt ?? 0);
    const snooze = snoozes.get(subject.key);
    const until = snoozedUntil(snooze, subject.newestAt);
    // Something new brought it back, so the "Needs you" count has it back too.
    if (snooze && until === null) clearSnooze(envId, subject.key);
    return {
      subject,
      related: relatedCampaign(subject, work.campaigns),
      investigation: hit?.summary ?? null,
      newSince: unseen.filter(isNew).length,
      leftover: hit !== undefined && hasLeftover(subject, known, hit.summary.createdAt, Boolean(hit.summary.recorded)),
      open: true,
      snoozedUntil: until,
    };
  });
  // Investigations whose detections are no longer open still belong here.
  for (const s of byKey.values()) items.push({ subject: s.subject, investigation: s.summary, newSince: 0, leftover: false, open: false, snoozedUntil: null });
  const meanings = meaningsFor(envId, items.flatMap((i) => i.subject.detections.map((d) => d.name)));
  return NextResponse.json({ ok: true, env: envId, items, meanings, track: trackRecord(envId), contained: work.contained, openTotal: work.open, elsewhere: work.elsewhere, confirmedMissed: work.confirmedMissed, sourceError });
}
