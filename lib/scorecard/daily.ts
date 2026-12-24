// New detections per day, from Falcon's hourly counts. Pure. Falcon only
// groups days in UTC, so hours are read and put into the reader's own days.

import type { Bucket } from "@/lib/mcp/aggregate-shape";

export const SEVERITIES = ["Critical", "High", "Medium", "Low", "Informational"] as const;

/** An hour's start (ms), then its count for each of SEVERITIES. */
export type Hour = [number, ...number[]];

export function toHours(buckets: Bucket[]): Hour[] {
  return buckets.flatMap((b): Hour[] => {
    const at = Number(b.key);
    if (!Number.isFinite(at) || b.count === 0) return [];
    const by = new Map(b.sub.severity?.buckets.map((s) => [s.key.toLowerCase(), s.count]));
    const counts = SEVERITIES.map((s) => by.get(s.toLowerCase()) ?? 0);
    // One without a severity Falcon names is counted with the lowest.
    counts[SEVERITIES.length - 1] += b.count - counts.reduce((x, y) => x + y, 0);
    return [[at, ...counts]];
  });
}

export type Day = { at: number; counts: number[]; total: number };

const startOf = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/** Every day of the period in local time, the empty ones too. */
export function toDays(hours: Hour[], days: number, now = Date.now()): Day[] {
  const today = new Date(startOf(now));
  const out = Array.from({ length: days }, (_, i): Day => ({
    at: new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)).getTime(),
    counts: SEVERITIES.map(() => 0),
    total: 0,
  }));
  const at = new Map(out.map((d) => [d.at, d]));
  for (const [h, ...counts] of hours) {
    const d = at.get(startOf(h));
    if (!d) continue;
    counts.forEach((n, i) => (d.counts[i] += n));
    d.total += counts.reduce((x, y) => x + y, 0);
  }
  return out;
}
