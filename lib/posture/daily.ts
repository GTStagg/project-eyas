import "server-only";
import { isBusy } from "@/lib/chat/in-flight";
import { getActiveEnvironment, getActiveEnvironmentId } from "@/lib/config/environments";
import { getDailyRecord } from "@/lib/config/store";
import { due } from "./due";
import { captureSnapshot, type CaptureResult } from "./snapshot";
import { getRecentSnapshots } from "./trend";

// Records the day's numbers once a day, so Scorecard can show how they move.
// Only counts are read from Falcon, and nothing leaves this machine. It's on
// unless it's turned off on Scorecard. No model is involved.

const FIRST_LOOK = 2 * 60_000;
const EVERY = 10 * 60_000;

type State = { timer: NodeJS.Timeout | null; running: Promise<CaptureResult> | null; tries: Map<string, { day: number; count: number; last: number }>; error: string | null };
const g = globalThis as unknown as { __eyasDailyRecord?: State };
const state = (g.__eyasDailyRecord ??= { timer: null, running: null, tries: new Map(), error: null });

const configured = () => Boolean(getActiveEnvironment().falcon.clientId);
const lastAt = (envId: string) => {
  const s = getRecentSnapshots(envId, 1)[0];
  return s ? Date.parse(s.capturedAt) : null;
};

/** One capture at a time, whoever asks. */
export function recordNow(): Promise<CaptureResult> {
  return (state.running ??= captureSnapshot()
    .then((r) => {
      state.error = r.ok ? null : (r.error ?? "It couldn't be recorded.");
      return r;
    })
    .finally(() => {
      state.running = null;
    }));
}

/** What the timer does each time it goes off. It waits while an agent is
 *  working, and covers the active environment only. */
export async function recordIfDue(now = Date.now()): Promise<CaptureResult | null> {
  if (!getDailyRecord() || !configured() || state.running || isBusy()) return null;
  const envId = getActiveEnvironmentId();
  const day = new Date(now).setHours(0, 0, 0, 0);
  const t = state.tries.get(envId);
  const tried = t?.day === day ? t : { day, count: 0, last: 0 };
  if (!due({ now, lastAt: lastAt(envId), tries: tried.count, triedAt: tried.last })) return null;
  state.tries.set(envId, { day, count: tried.count + 1, last: now });
  return recordNow();
}

export function startDailyRecord(): void {
  if (state.timer) return;
  const tick = () =>
    void recordIfDue().catch((e: unknown) => console.warn("[posture] the daily record failed:", e instanceof Error ? e.message : String(e)));
  setTimeout(tick, FIRST_LOOK).unref();
  state.timer = setInterval(tick, EVERY);
  state.timer.unref();
}

export type RecordStatus = { daily: boolean; ready: boolean; running: boolean; lastAt: number | null; error: string | null };
export const recordStatus = (envId: string): RecordStatus => ({
  daily: getDailyRecord(),
  ready: configured(),
  running: state.running !== null,
  lastAt: lastAt(envId),
  error: state.error,
});
