import { WINDOW_DAYS, windowStart } from "@/lib/queue/open";
import type { InboxItem } from "./types";

// Where a host or identity belongs on Today, and the line on top. Pure
// (scripts/test-investigations.mjs).

/** Medium and up. Below this, rows are folded away until asked for. */
export const NEEDS_ATTENTION = 40;

const isRunning = (i: InboxItem) => i.investigation?.status === "running";
export const isApplying = (i: InboxItem) => i.investigation?.planStatus === "executing";
/** The decision never reached Falcon, and its detections are still open. */
export const didntLand = (i: InboxItem) => i.open && Boolean(i.investigation?.decision && i.investigation.planProblem);
/** A finished investigation nobody has given a verdict. */
export const isUndecided = (i: InboxItem) => i.investigation?.status === "ready" && !i.investigation.decision;
const isSettled = (i: InboxItem) => Boolean(i.investigation?.decision) && i.newSince === 0 && !i.leftover && !didntLand(i);

/** Called a real threat here, but Falcon was never told, for instance because
 *  the plan wasn't approved. */
export const notRecorded = (i: InboxItem) =>
  i.open && !i.subject.confirmed && isSettled(i) && !isApplying(i) && i.investigation?.decision === "true_positive" && !i.investigation.recorded;

/** Nothing is left to decide, but a confirmed threat is still open in Falcon.
 *  A verdict says what it is. Only closing it says it has been dealt with. */
export function needsCleanUp(i: InboxItem): boolean {
  const { confirmed = 0, undecided = 0, detections } = i.subject;
  if (notRecorded(i)) return true;
  if (!i.open || confirmed === 0) return false;
  return (undecided === 0 && detections.every((d) => d.recorded)) || isSettled(i);
}

/** What can be put off. */
export const canWait = (i: InboxItem) => i.open && !isRunning(i) && !isApplying(i) && (!isSettled(i) || needsCleanUp(i));
/** A finished investigation is decided on its own page, next to its evidence. */
export const canDecide = (i: InboxItem) => canWait(i) && !isUndecided(i) && !needsCleanUp(i);

export type Place = "decide" | "running" | "cleanup" | "open" | "low" | "later" | "done";

export function placeOf(i: InboxItem): Place {
  if (isRunning(i)) return "running";
  if (i.snoozedUntil && canWait(i)) return "later";
  if (isUndecided(i)) return "decide";
  if (isApplying(i)) return i.investigation?.decision === "true_positive" ? "cleanup" : "done";
  if (needsCleanUp(i)) return "cleanup";
  if (isSettled(i)) return "done";
  return i.subject.severity >= NEEDS_ATTENTION ? "open" : "low";
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** `limit`: rows shown until the rest is asked for with `more`. */
export type Section = { id: string; title: string; folded?: boolean; limit?: number; more?: string; recent?: number; items: InboxItem[] };

export function toSections(items: InboxItem[], now = Date.now()): Section[] {
  const by = (id: string) => items.filter((i) => placeOf(i) === id);
  // Old ones pile up when nobody closes them, and mustn't bury today's work.
  const start = Date.parse(windowStart(now));
  const cleanup = by("cleanup");
  const recent = cleanup.filter((i) => Date.parse(i.subject.newestAt ?? "") >= start);
  const older = cleanup.filter((i) => !recent.includes(i));
  return [
    { id: "decide", title: "Ready for your decision", items: by("decide") },
    { id: "running", title: "Being investigated", items: by("running") },
    {
      id: "cleanup",
      title: "Confirmed, still to clean up",
      limit: Math.min(5, recent.length),
      more: recent.length <= 5 ? `older than ${WINDOW_DAYS} days` : "more",
      recent: recent.length,
      items: [...recent, ...older],
    },
    { id: "open", title: "Needs a look", items: by("open") },
    { id: "low", title: "Low priority", folded: true, items: by("low") },
    { id: "later", title: "Reminders", folded: true, items: by("later") },
    { id: "done", title: "Decided", folded: true, items: by("done") },
  ].filter((s) => s.items.length > 0);
}

export function summary(sections: Section[]): string {
  const n = (id: string) => sections.find((s) => s.id === id)?.items ?? [];
  const decide = n("decide").length;
  const open = n("open");
  if (decide) return `${plural(decide, "investigation")} ${decide === 1 ? "is" : "are"} ready for your decision.`;
  const cleanup = n("cleanup");
  const recent = sections.find((s) => s.id === "cleanup")?.recent ?? 0;
  if (recent) {
    const first = recent === 1 ? `${cleanup[0].subject.title} has a confirmed threat to clean up.` : `${recent} things have a confirmed threat to clean up.`;
    return open.length ? `${first} ${open.length === 1 ? `${open[0].subject.title} needs` : `${open.length} others need`} a look.` : first;
  }
  if (open.length === 1) return `${open[0].subject.title} needs a look.`;
  if (open.length) return `${open.length} things need a look. Start with ${open[0].subject.title}.`;
  if (n("running").length) return "Investigations are running. They keep going if you leave this page.";
  if (cleanup.length) return `Nothing new. ${plural(cleanup.length, "older confirmed threat")} ${cleanup.length === 1 ? "is" : "are"} still open.`;
  if (n("later").length && !n("low").length) return "Nothing needs you until your next reminder.";
  if (n("low").length) return "Nothing urgent. Only low-priority detections are open.";
  return "Nothing needs you right now.";
}
