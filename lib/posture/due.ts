/** Failed captures are tried again, but not all day. */
export const MAX_TRIES = 3;
const WAIT = 60 * 60_000;

/** True when today has no record yet and it isn't too soon to try. Pure. */
export function due(s: { now: number; lastAt: number | null; tries: number; triedAt: number }): boolean {
  const today = new Date(s.now).setHours(0, 0, 0, 0);
  if (s.lastAt !== null && s.lastAt >= today) return false;
  return s.tries < MAX_TRIES && (s.tries === 0 || s.now - s.triedAt >= WAIT);
}
