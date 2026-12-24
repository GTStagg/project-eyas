import "server-only";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { postureSnapshots } from "@/lib/db/schema";
import type { Recorded } from "./series";
import { POSTURE_SCHEMA_VERSION, emptyPostureMetrics, type PostureMetrics, type PostureSnapshot } from "./types";

// Reads the daily record (posture_snapshots). No Falcon calls. Rows from an
// older version counted differently, so nothing here reads them.

const DEFAULT_LIMIT = 60;

const current = (envId: string) => and(eq(postureSnapshots.envId, envId), eq(postureSnapshots.schemaVersion, POSTURE_SCHEMA_VERSION));

function decodeRow(row: {
  id: number;
  capturedAt: string;
  envId: string;
  schemaVersion: number;
  metricsJson: string;
  captureMs: number | null;
  partial: boolean;
}): PostureSnapshot {
  let metrics: PostureMetrics;
  try {
    metrics = JSON.parse(row.metricsJson) as PostureMetrics;
  } catch {
    metrics = emptyPostureMetrics();
  }
  return {
    id: row.id,
    capturedAt: row.capturedAt,
    envId: row.envId,
    schemaVersion: row.schemaVersion,
    metrics,
    captureMs: row.captureMs ?? null,
    partial: row.partial,
  };
}

// Newest-first. `limit` bounds the read; defaults cover ~2 months of daily caps.
export function getRecentSnapshots(envId: string, limit = DEFAULT_LIMIT): PostureSnapshot[] {
  const rows = db()
    .select()
    .from(postureSnapshots)
    .where(current(envId))
    .orderBy(desc(postureSnapshots.capturedAt))
    .limit(limit)
    .all();
  return rows.map(decodeRow);
}

// Total snapshots stored for an env — cheap COUNT, no JSON decode.
export function countSnapshots(envId: string): number {
  const row = db()
    .select({ c: sql<number>`count(*)` })
    .from(postureSnapshots)
    .where(current(envId))
    .get() as { c: number } | undefined;
  return row?.c ?? 0;
}

/** The recorded days since a time, oldest first, counted the current way. */
export function getRecords(envId: string, since: number): Recorded[] {
  return db()
    .select()
    .from(postureSnapshots)
    .where(and(current(envId), gte(postureSnapshots.capturedAt, new Date(since).toISOString())))
    .orderBy(asc(postureSnapshots.capturedAt))
    .all()
    .map(decodeRow)
    .map((r) => ({ at: Date.parse(r.capturedAt), metrics: r.metrics }));
}
