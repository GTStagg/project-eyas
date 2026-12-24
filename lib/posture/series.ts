// The daily record as lines over time. Pure.

import type { Metric, PostureMetrics } from "./types";

export type Recorded = { at: number; metrics: PostureMetrics };

export type Panel = { key: string; label: string; hint: string; href: string; read: (m: PostureMetrics) => Metric };

/** All of these are better when they go down. */
export const PANELS: Panel[] = [
  { key: "open", label: "Open detections", hint: "Endpoint, from the last 14 days", href: "/queue", read: (m) => m.detections.open },
  { key: "hosts", label: "Hosts with open detections", hint: "From the last 14 days", href: "/hosts", read: (m) => m.detections.at_risk_hosts },
  { key: "exploited", label: "Vulnerabilities being exploited", hint: "Open, one per host and CVE", href: "/vulnerabilities", read: (m) => m.vulns.exploited },
  { key: "critical", label: "Critical vulnerabilities", hint: "Open, one per host and CVE", href: "/vulnerabilities", read: (m) => m.vulns.open_critical },
  { key: "unmanaged", label: "Devices without a sensor", hint: "Seen on the network, not protected", href: "/discover", read: (m) => m.coverage.unmanaged },
  { key: "cases", label: "Open cases", hint: "Not closed yet", href: "/cases", read: (m) => m.cases.open },
];

export type Point = { at: number; value: Metric };

const startOf = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/** One point per local day, null where nothing was recorded. The last record
 *  of a day counts. Starts at the first record, so a new one isn't squeezed
 *  against the right edge of an empty chart. */
export function toPoints(records: Recorded[], read: Panel["read"], days: number, now = Date.now()): Point[] {
  const byDay = new Map<number, Metric>();
  for (const r of [...records].sort((a, b) => a.at - b.at)) byDay.set(startOf(r.at), read(r.metrics) ?? byDay.get(startOf(r.at)) ?? null);
  const today = new Date(startOf(now));
  const all = Array.from({ length: days }, (_, i): Point => {
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)).getTime();
    return { at, value: byDay.get(at) ?? null };
  });
  const first = all.findIndex((p) => p.value !== null);
  return first < 0 ? [] : all.slice(first);
}

/** First and last recorded values, and how far apart. */
export function change(points: Point[]): { first: Point; last: Point; delta: number } | null {
  const known = points.filter((p): p is { at: number; value: number } => p.value !== null);
  if (known.length === 0) return null;
  const [first, last] = [known[0], known[known.length - 1]];
  return { first, last, delta: last.value - first.value };
}
