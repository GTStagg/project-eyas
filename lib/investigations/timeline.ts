import { matchKey, type FoundGroup } from "./matching";
import type { QuickVerdict, SubjectDetection } from "./types";

// Deciding part of a host's open detections, chosen by when they happened and
// what kind they are. Pure (scripts/test-investigations.mjs).
//
// The browser names a time span and kinds by position. The server works out
// which detections that means from the list it holds, and shows them by
// activity before anything can be approved.

type Candidate = Omit<SubjectDetection, "label">;

export type TimelineKind = { name: string; severity: number; count: number; meaning?: string };
export type TimelineItem = { at: number; kind: number; severity: number; decided: boolean };
export type TimelineView = {
  ok: true;
  /** Names the list the server holds. */
  token: string;
  title: string;
  items: TimelineItem[];
  kinds: TimelineKind[];
  /** Only the newest open detections were read. */
  partial: boolean;
};

/** Undecided first by severity, so the worst kinds lead the list. */
export function toTimeline(list: Candidate[], meanings: Record<string, string>): Pick<TimelineView, "items" | "kinds"> {
  const kinds = new Map<string, TimelineKind>();
  for (const d of list) {
    const k = kinds.get(d.name) ?? { name: d.name, severity: 0, count: 0, ...(meanings[d.name] && { meaning: meanings[d.name] }) };
    k.severity = Math.max(k.severity, d.severity);
    if (!d.recorded) k.count++;
    kinds.set(d.name, k);
  }
  const order = [...kinds.values()].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || b.severity - a.severity || b.count - a.count || a.name.localeCompare(b.name));
  const place = new Map(order.map((k, i) => [k.name, i]));
  return {
    kinds: order,
    items: list.flatMap((d) => {
      const at = Date.parse(d.createdAt ?? "");
      return Number.isNaN(at) ? [] : [{ at, kind: place.get(d.name)!, severity: d.severity, decided: Boolean(d.recorded) }];
    }),
  };
}

export type Choice = { from: number; to: number; kinds: number[] };

/** Null unless it is a real span and distinct positions in the list of kinds. */
export function parseChoice(raw: { from?: unknown; to?: unknown; kinds?: unknown }, kinds: number): Choice | null {
  const { from, to, kinds: picked } = raw;
  if (typeof from !== "number" || typeof to !== "number" || !Number.isFinite(from) || !Number.isFinite(to) || from > to) return null;
  if (!Array.isArray(picked) || picked.length === 0 || new Set(picked).size !== picked.length) return null;
  if (!picked.every((k) => Number.isInteger(k) && k >= 0 && k < kinds)) return null;
  return { from, to, kinds: picked as number[] };
}

/** The undecided detections in the span (both ends included), by activity.
 *  A false positive closes them and teaches Eyas what to offer next time, so
 *  one whose command is missing, cut or was decided the other way before is
 *  left out and counted in `left`. */
export function choose(
  list: Candidate[],
  names: string[],
  choice: Choice,
  verdict: QuickVerdict,
  threats: ReadonlySet<string>,
): { groups: FoundGroup[]; left: number } {
  const wanted = new Set(choice.kinds.map((k) => names[k]));
  const groups = new Map<string, FoundGroup>();
  let left = 0;
  for (const d of list) {
    const at = Date.parse(d.createdAt ?? "");
    if (d.recorded || d.status === "closed" || !wanted.has(d.name) || !(at >= choice.from && at <= choice.to)) continue;
    const key = matchKey(d, verdict);
    if (verdict === "false_positive" && (!key || threats.has(matchKey(d, "true_positive") ?? ""))) {
      left++;
      continue;
    }
    // Without a command to compare, only the same file under the same name for
    // the same account counts as one activity.
    const id = key ?? JSON.stringify(["none", d.name, d.sha256 ?? d.filepath ?? d.filename ?? "", d.user ?? "", d.cmdline ?? ""]);
    const g = groups.get(id) ?? { same: false, names: [], severity: 0, first: d, items: [] };
    if (!g.names.includes(d.name)) g.names.push(d.name);
    g.severity = Math.max(g.severity, d.severity);
    g.items.push(d);
    groups.set(id, g);
  }
  return { groups: [...groups.values()].sort((a, b) => b.severity - a.severity || b.items.length - a.items.length), left };
}

export type Bucket = { from: number; to: number };
const MINUTE = 60_000;
const WIDTHS = [1, 5, 15, 30, 60, 180, 360, 720, 1440, 2880, 10080].map((m) => m * MINUTE);

/** Even slices over the whole span, at most `max`, starting on a round local
 *  time. `offset` is the local time zone's, in ms. */
export function toBuckets(times: number[], max: number, offset = 0): Bucket[] {
  if (times.length === 0) return [];
  let first = times[0];
  let last = times[0];
  for (const t of times) {
    if (t < first) first = t;
    if (t > last) last = t;
  }
  const start = (w: number) => Math.floor((first + offset) / w) * w - offset;
  const count = (w: number) => Math.floor((last - start(w)) / w) + 1;
  const width = WIDTHS.find((w) => count(w) <= max) ?? Math.ceil((last - first + 1) / max);
  return Array.from({ length: count(width) }, (_, i) => ({ from: start(width) + i * width, to: start(width) + (i + 1) * width - 1 }));
}

export type Burst = Bucket & { count: number };

/** Runs of activity with no gap longer than `gap`, busiest first. */
export function toBursts(times: number[], gap = 30 * MINUTE): Burst[] {
  const out: Burst[] = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    const b = out[out.length - 1];
    if (b && t - b.to <= gap) {
      b.to = t;
      b.count++;
    } else out.push({ from: t, to: t, count: 1 });
  }
  return out.filter((b) => b.count > 1).sort((a, b) => b.count - a.count || b.to - a.to);
}
