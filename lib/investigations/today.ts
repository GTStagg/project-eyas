import type { InboxItem } from "./types";

// Where a host or identity belongs on Today. Pure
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

/** Nothing is left to decide, but a confirmed threat is still open in Falcon.
 *  A verdict says what it is. Only closing it says it has been dealt with. */
export function needsCleanUp(i: InboxItem): boolean {
  const { confirmed = 0, undecided = 0, detections } = i.subject;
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
