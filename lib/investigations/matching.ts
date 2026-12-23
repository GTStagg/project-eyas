import type { MatchGroup, QuickVerdict, SubjectDetection } from "./types";

// Which other open detections on a host are the same activity as ones the
// operator already decided. Pure (scripts/test-investigations.mjs).
//
// This feeds a write, so it errs towards leaving things open. Every part of a
// command counts except long numbers in local file paths, which tools and
// attack scripts make up on each run (C:\Windows\TEMP\sec1159487609.hiv).
// Addresses, domains, shares and switches have to be identical.

/** Commands are stored up to this length. One that fills it was cut, so what
 *  came after is unknown and it can't be compared. */
const STORED_COMMAND = 2000;
const LOCAL_PATH = /^(?:[A-Za-z]:)?[\\/](?![\\/])/;

export const maskPaths = (s: string): string =>
  s.replace(/[^\s"']+/g, (t) => (LOCAL_PATH.test(t) && !t.includes("://") ? t.replace(/\d{6,}/g, "#") : t));

/** Null when there isn't enough to compare. */
export function matchKey(d: Omit<SubjectDetection, "label">, verdict: QuickVerdict): string | null {
  if (!d.cmdline || d.cmdline.length >= STORED_COMMAND || (!d.sha256 && !d.filepath)) return null;
  const activity = [d.sha256?.toLowerCase() ?? "", maskPaths(d.filepath ?? ""), d.user ?? "", maskPaths(d.cmdline)];
  // Falcon often raises one command under several names. For a real threat
  // they are all the same threat. For a false positive the name matters: a
  // trusted script that starts stealing passwords is not the same alert.
  return JSON.stringify(verdict === "false_positive" ? [...activity, d.name, d.techniqueId ?? d.technique ?? ""] : activity);
}

type FoundGroup = Omit<MatchGroup, "items"> & { items: Array<MatchGroup["items"][number] & { id: string }> };

/** The first `limit` detections, most severe groups first. A group that
 *  doesn't fit is split, so there is always something to confirm. */
export function takeMatches(groups: FoundGroup[], limit: number): FoundGroup[] {
  let room = limit;
  return groups.flatMap((g) => {
    const items = g.items.slice(0, room);
    room -= items.length;
    return items.length ? [{ ...g, items }] : [];
  });
}

export type Decided = { verdict: QuickVerdict; detections: SubjectDetection[] };

export function findMatches(
  verdict: QuickVerdict,
  decided: Decided[],
  open: Array<Omit<SubjectDetection, "label">>,
): { ids: string[]; groups: FoundGroup[] } {
  const keys = new Set<string>();
  const done = new Set<string>();
  const disputed = new Set<string>();
  for (const { verdict: v, detections } of decided) {
    for (const d of detections) {
      done.add(d.id);
      const key = matchKey(d, verdict);
      if (key && v === verdict) keys.add(key);
      // The same activity decided the other way needs a person each time.
      const activity = matchKey(d, "true_positive");
      if (activity && v !== verdict) disputed.add(activity);
    }
  }
  const groups = new Map<string, FoundGroup>();
  const ids: string[] = [];
  for (const d of open) {
    const key = matchKey(d, verdict);
    if (!key || !keys.has(key) || done.has(d.id) || d.recorded || d.status === "closed") continue;
    if (disputed.has(matchKey(d, "true_positive")!)) continue;
    ids.push(d.id);
    const g = groups.get(key) ?? { names: [], severity: 0, items: [] };
    if (!g.names.includes(d.name)) g.names.push(d.name);
    g.severity = Math.max(g.severity, d.severity);
    g.items.push({ id: d.id, command: d.cmdline!, at: d.createdAt });
    groups.set(key, g);
  }
  return { ids, groups: [...groups.values()].sort((a, b) => b.severity - a.severity || b.items.length - a.items.length) };
}
