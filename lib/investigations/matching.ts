import type { MatchGroup, QuickVerdict, SubjectDetection } from "./types";

// Which other open detections on a host are the same activity as ones the
// operator already decided. Pure (scripts/test-investigations.mjs).
//
// This feeds a write, so it errs towards leaving things open. Every part of a
// command counts except long numbers in local file paths, which tools and
// attack scripts make up on each run (C:\Windows\TEMP\sec1159487609.hiv).
// Addresses, domains, shares and switches have to be identical.

type Candidate = Omit<SubjectDetection, "label">;

/** Commands are stored up to this length. One that fills it was cut, so what
 *  came after is unknown and it can't be compared. */
const STORED_COMMAND = 2000;
const LOCAL_PATH = /^(?:[A-Za-z]:)?[\\/](?![\\/])/;

export const maskPaths = (s: string): string =>
  s.replace(/[^\s"']+/g, (t) => (LOCAL_PATH.test(t) && !t.includes("://") ? t.replace(/\d{6,}/g, "#") : t));

/** A command that is only the program says nothing about what it did. */
function isBare(d: Candidate): boolean {
  const cmd = d.cmdline!.replace(/"/g, "").trim().toLowerCase();
  const program = (d.filepath ?? d.filename ?? "").split(/[\\/]/).pop()!.toLowerCase();
  return !/\s/.test(cmd) || (program !== "" && cmd.endsWith(program));
}

/** Null when there isn't enough to compare. */
export function matchKey(d: Candidate, verdict: QuickVerdict): string | null {
  if (!d.cmdline || d.cmdline.length >= STORED_COMMAND || (!d.sha256 && !d.filepath)) return null;
  const activity = [d.sha256?.toLowerCase() ?? "", maskPaths(d.filepath ?? ""), d.user ?? "", maskPaths(d.cmdline)];
  // Falcon often raises one command under several names. For a real threat
  // they are all the same threat. For a false positive the name matters: a
  // trusted script that starts stealing passwords is not the same alert. It also
  // matters when the command alone doesn't say what happened.
  return JSON.stringify(verdict === "false_positive" || isBare(d) ? [...activity, d.name, d.techniqueId ?? d.technique ?? ""] : activity);
}

/** One activity. `first` stands for all of them: their keys are the same. */
export type FoundGroup = { same: boolean; names: string[]; severity: number; first: Candidate; items: Candidate[] };

/** What the page shows. Detection ids stay on the server. */
export const showGroup = ({ same, names, severity, first, items }: FoundGroup): MatchGroup => ({
  same,
  names,
  severity,
  user: first.user,
  file: first.filepath ?? first.filename,
  sha256: first.sha256,
  items: items.map((d) => ({ command: d.cmdline!, at: d.createdAt })),
});

/** The groups at these positions, or null unless every one is a real, distinct
 *  position in the list that was shown. */
export function pickGroups(groups: FoundGroup[], picks: unknown): FoundGroup[] | null {
  if (!Array.isArray(picks) || picks.length === 0 || new Set(picks).size !== picks.length) return null;
  const chosen = picks.map((n) => (Number.isInteger(n) ? groups[n as number] : undefined));
  return chosen.every((g): g is FoundGroup => Boolean(g)) ? chosen : null;
}

/** The first `limit` detections, in the order given. A group that
 *  doesn't fit is split, so there is always something to confirm. */
export function takeMatches(groups: FoundGroup[], limit: number): FoundGroup[] {
  let room = limit;
  return groups.flatMap((g) => {
    const items = g.items.slice(0, room);
    room -= items.length;
    return items.length ? [{ ...g, items }] : [];
  });
}

export type Decided = { verdict: QuickVerdict; detections: Candidate[] };

/** Open detections by activity: the ones that match a decision first, then, for
 *  a true positive, the different ones an operator can add by hand. A false
 *  positive closes detections, so nothing different is offered for it.
 *  `left` counts the undecided ones in no group. */
export function findMatches(verdict: QuickVerdict, decided: Decided[], open: Candidate[]): { groups: FoundGroup[]; left: number } {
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
  let left = 0;
  for (const d of open) {
    if (done.has(d.id) || d.recorded || d.status === "closed") continue;
    const key = matchKey(d, verdict);
    const same = key !== null && keys.has(key);
    if (!key || disputed.has(matchKey(d, "true_positive")!) || (!same && verdict !== "true_positive")) {
      left++;
      continue;
    }
    const g = groups.get(key) ?? { same, names: [], severity: 0, first: d, items: [] };
    if (!g.names.includes(d.name)) g.names.push(d.name);
    g.severity = Math.max(g.severity, d.severity);
    g.items.push(d);
    groups.set(key, g);
  }
  const order = (a: FoundGroup, b: FoundGroup) =>
    Number(b.same) - Number(a.same) || b.severity - a.severity || b.items.length - a.items.length;
  return { groups: [...groups.values()].sort(order), left };
}
