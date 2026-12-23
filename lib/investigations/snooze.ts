import "server-only";
import { rawDb } from "@/lib/db/client";

// "Remind me later" on Today. Kept per tenant, like everything else there.

export type Snooze = { until: number; newestAt: string | null };

export function setSnooze(envId: string, subjectKey: string, until: number, newestAt: string | undefined): void {
  rawDb().transaction(() => {
    rawDb().prepare("DELETE FROM inbox_snoozes WHERE until <= ?").run(Date.now());
    rawDb()
      .prepare("INSERT OR REPLACE INTO inbox_snoozes (env_id, subject_key, until, newest_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(envId, subjectKey, until, newestAt ?? null, Date.now());
  })();
}

export function clearSnooze(envId: string, subjectKey: string): void {
  rawDb().prepare("DELETE FROM inbox_snoozes WHERE env_id = ? AND subject_key = ?").run(envId, subjectKey);
}

export function activeSnoozes(envId: string, now = Date.now()): Map<string, Snooze> {
  const rows = rawDb()
    .prepare("SELECT subject_key, until, newest_at FROM inbox_snoozes WHERE env_id = ? AND until > ?")
    .all(envId, now) as Array<{ subject_key: string; until: number; newest_at: string | null }>;
  return new Map(rows.map((r) => [r.subject_key, { until: r.until, newestAt: r.newest_at }]));
}

/** When the row comes back, or null if it should show now. A detection newer
 *  than the ones that were put off always brings it back. */
export function snoozedUntil(s: Snooze | undefined, newestAt: string | undefined): number | null {
  if (!s) return null;
  if (newestAt && (!s.newestAt || Date.parse(newestAt) > Date.parse(s.newestAt))) return null;
  return s.until;
}
