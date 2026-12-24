import "server-only";

// Shape of the scorecard: what was done from this console. Read from Eyas's own
// database, for the active environment only. Rows from before environments were
// recorded (env_id NULL) are left out rather than mixed in.

// Incident-response engagements run from this console, aggregated over the
// trailing window. Durations are in ms. "Prev" fields cover the immediately
// preceding window of equal length, for a period-over-period read.
export type OperationsMetrics = {
  engagements: number;
  engagementsPrev: number;
  medianCloseMs: number | null; // null when no engagements in the window
  meanCloseMs: number | null;
  detectionsResolved: number;
  detectionsResolvedPrev: number;
  actions: {
    reviewed: number; // tool calls that hit an approval gate (approval !== "none")
    allowed: number;
    declined: number;
    expired: number; // approval timed out
  };
  turns: number;
  iterations: number;
  erroredEngagements: number;
};

// Breadth of agentic work, from the cost ledger. One row per surface that ran
// at least once in the window. `runs` = agent turns logged for that surface.
export type ActivitySurface = { surface: string; runs: number };
export type ActivityMetrics = {
  totalRuns: number;
  totalRunsPrev: number;
  iterations: number;
  bySurface: ActivitySurface[];
};

export type Scorecard = {
  windowDays: number;
  generatedAt: string;
  operations: OperationsMetrics;
  activity: ActivityMetrics;
};

export function emptyOperations(): OperationsMetrics {
  return {
    engagements: 0,
    engagementsPrev: 0,
    medianCloseMs: null,
    meanCloseMs: null,
    detectionsResolved: 0,
    detectionsResolvedPrev: 0,
    actions: { reviewed: 0, allowed: 0, declined: 0, expired: 0 },
    turns: 0,
    iterations: 0,
    erroredEngagements: 0,
  };
}

export function emptyActivity(): ActivityMetrics {
  return { totalRuns: 0, totalRunsPrev: 0, iterations: 0, bySurface: [] };
}
