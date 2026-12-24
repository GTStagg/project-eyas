import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { loadCaseCounts } from "@/lib/cases/load";
import { caseSearch } from "@/lib/cases/search";
import { aggregateDetections } from "@/lib/mcp/aggregate";
import { db } from "@/lib/db/client";
import { postureSnapshots } from "@/lib/db/schema";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import {
  normalizePolicies,
  normalizeContentPatterns,
  summarizeDataProtection,
} from "@/lib/dataprotection/posture";
import { fetchDataSecurityEntities } from "@/lib/dataprotection/fetch";
import { fetchPreventionPosture } from "@/lib/prevention/posture";
import { nativeSearchPayload } from "@/lib/mcp/native-payload";
import { CONTAINED_HOSTS_FILTER } from "@/lib/hosts/contained";
import { identityDetectionSearchArgs } from "@/lib/identity/detections";
import { openFilter, windowStart } from "@/lib/queue/open";
import { EXPLOITED_FILTER } from "@/lib/vulnerabilities/signals";
import {
  POSTURE_SCHEMA_VERSION,
  emptyPostureMetrics,
  metricsArePartial,
  type PostureMetrics,
} from "./types";

// Deterministic point-in-time capture of the tenant's posture, written to
// posture_snapshots for trending. Pure data gathering — no LLM. Each of the
// seven categories is captured independently under Promise.allSettled: a
// rejected category (missing scope, upstream error) leaves its metrics null
// and flips the snapshot's `partial` flag, rather than failing the whole
// capture. Counts come from Falcon's own totals, never from counting a page of
// rows: a capped page would record a flat line at the cap.

/** How many rows match, without reading them. Null when Falcon didn't say. */
async function total(mcp: Client, tool: string, args: Record<string, unknown>): Promise<number | null> {
  const p = await nativeSearchPayload(mcp, tool, { ...args, limit: 1 });
  if (p.scope_pending === true) return null;
  if (p.ok !== true) throw new Error(String(p.error ?? "Falcon didn't answer."));
  return typeof p.total === "number" ? p.total : null;
}

/** Counts that fail one by one, so one bad answer doesn't lose the others. */
async function totals<K extends string>(jobs: Record<K, Promise<number | null>>): Promise<Record<K, number | null>> {
  const keys = Object.keys(jobs) as K[];
  const got = await Promise.allSettled(keys.map((k) => jobs[k]));
  if (got.every((g) => g.status === "rejected")) throw (got[0] as PromiseRejectedResult).reason;
  return Object.fromEntries(keys.map((k, i) => [k, got[i].status === "fulfilled" ? (got[i] as PromiseFulfilledResult<number | null>).value : null])) as Record<K, number | null>;
}

// ---- detections -----------------------------------------------------------

/** The same open detections as Today and Detections. */
async function captureDetections(mcp: Client): Promise<Pick<PostureMetrics, "detections">> {
  const filter = openFilter(windowStart());
  const count = (extra = "") => total(mcp, "falcon_search_detections", { filter: filter + extra });
  const hosts = async () => {
    const a = await aggregateDetections(mcp, { field: "device.device_id", type: "cardinality", filter });
    if (!a.ok) throw new Error(a.error);
    return a.scope_pending ? null : (a.buckets[0]?.value ?? 0);
  };
  return {
    detections: await totals({
      open: count(),
      critical: count("+severity_name:'Critical'"),
      high: count("+severity_name:'High'"),
      contained_hosts: total(mcp, "falcon_search_hosts", { filter: CONTAINED_HOSTS_FILTER }),
      at_risk_hosts: hosts(),
    }),
  };
}

// ---- vulnerabilities ------------------------------------------------------

async function captureVulns(mcp: Client): Promise<Pick<PostureMetrics, "vulns">> {
  const count = (filter: string) => total(mcp, "falcon_search_vulnerabilities", { filter: `status:'open'+${filter}`, facet: ["cve"] });
  return {
    vulns: await totals({
      open_critical: count("cve.exprt_rating:['CRITICAL']"),
      open_high: count("cve.exprt_rating:['HIGH']"),
      exploited: count(EXPLOITED_FILTER),
    }),
  };
}

// ---- coverage (Falcon Discover) -------------------------------------------

const STALE_DAYS = 30;

async function captureCoverage(mcp: Client): Promise<Pick<PostureMetrics, "coverage">> {
  const [assets, stale] = await Promise.all([
    nativeSearchPayload(mcp, "falcon_search_assets", { include_type_totals: true, limit: 1 }),
    total(mcp, "falcon_search_hosts", { filter: `last_seen:<'${new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString()}'` }).catch(() => null),
  ]);
  const t = (assets.totals_by_entity_type ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : null);
  return { coverage: { managed: n(t.managed), unmanaged: n(t.unmanaged), stale_hosts: stale } };
}

// ---- identity -------------------------------------------------------------

async function captureIdentity(mcp: Client): Promise<Pick<PostureMetrics, "identity">> {
  const rules = async () => {
    const p = await nativeSearchPayload(mcp, "falcon_search_idp_policy_rules", { limit: 500 });
    if (p.ok !== true || p.scope_pending === true || !Array.isArray(p.items)) return null;
    return (p.items as Array<{ enabled?: boolean }>).filter((x) => x.enabled === true).length;
  };
  return {
    identity: await totals({
      idp_detections_7d: total(mcp, "falcon_search_detections", { filter: identityDetectionSearchArgs({ hours: 168 }).filter }),
      policy_rules_enabled: rules(),
    }),
  };
}

// ---- prevention -----------------------------------------------------------

async function capturePrevention(mcp: Client): Promise<Pick<PostureMetrics, "prevention">> {
  const p = await fetchPreventionPosture(mcp);
  if (!p.ok || "scope_pending" in p) {
    return { prevention: { policies_preventing: null, policies_detect_only: null } };
  }
  let preventing = 0;
  let detectOnly = 0;
  for (const it of p.items) {
    const isDetectOnly = it.flags.some((f) => f.endsWith("_detect_only"));
    if (isDetectOnly) detectOnly += 1;
    if (it.enabled && !isDetectOnly) preventing += 1;
  }
  return {
    prevention: { policies_preventing: preventing, policies_detect_only: detectOnly },
  };
}

// ---- data protection ------------------------------------------------------

async function captureDataProtection(
  mcp: Client,
): Promise<Pick<PostureMetrics, "dataProtection">> {
  // Policies require platform_name; probe win first to short-circuit on a
  // missing scope (mirrors /data-protection). Paged — see lib/dataprotection/fetch.
  const win = await fetchDataSecurityEntities(mcp, "policy", { platform_name: "win" });
  if (win.kind === "scope_pending") {
    return { dataProtection: { policies_enabled: null, content_patterns: null } };
  }
  if (win.kind === "error") throw new Error(win.error);

  const [mac, patterns] = await Promise.all([
    fetchDataSecurityEntities(mcp, "policy", { platform_name: "mac" }),
    fetchDataSecurityEntities(mcp, "content_pattern"),
  ]);
  // A failed read must not record as "0 content patterns" in posture history.
  if (mac.kind === "error") throw new Error(mac.error);
  if (patterns.kind === "error") throw new Error(patterns.error);

  const policies = [
    ...normalizePolicies(win.rows, "win"),
    ...normalizePolicies(mac.kind === "ok" ? mac.rows : [], "mac"),
  ];
  const posture = summarizeDataProtection(
    policies,
    [],
    normalizeContentPatterns(patterns.kind === "ok" ? patterns.rows : []),
  );

  return {
    dataProtection: {
      policies_enabled: posture.policyCounts.enabled,
      content_patterns: posture.contentPatternCount,
    },
  };
}

// ---- cases ----------------------------------------------------------------

async function captureCases(mcp: Client): Promise<Pick<PostureMetrics, "cases">> {
  const { counts, scopePending, errors } = await loadCaseCounts(caseSearch(mcp));
  if (scopePending) {
    return { cases: { total: null, open: null, unassigned: null, high_sev: null } };
  }
  if (Object.values(counts).every((v) => v === null)) throw new Error(errors.join("; "));
  return { cases: counts };
}

// ---- orchestration + persistence ------------------------------------------

function countNonNull(m: PostureMetrics): number {
  let n = 0;
  for (const cat of Object.values(m)) {
    for (const v of Object.values(cat as Record<string, unknown>)) {
      if (v !== null) n += 1;
    }
  }
  return n;
}

function insertSnapshot(
  metrics: PostureMetrics,
  meta: { capturedAt: string; envId: string; captureMs: number; partial: boolean },
): { ok: true } | { ok: false; error: string } {
  try {
    db()
      .insert(postureSnapshots)
      .values({
        capturedAt: meta.capturedAt,
        envId: meta.envId,
        schemaVersion: POSTURE_SCHEMA_VERSION,
        metricsJson: JSON.stringify(metrics),
        captureMs: meta.captureMs,
        partial: meta.partial,
      })
      .run();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type CaptureResult = {
  ok: boolean;
  envId: string;
  capturedAt: string;
  captureMs: number;
  partial: boolean;
  metricsWritten: number;
  error?: string;
};

// Capture one posture snapshot for the active environment and persist it.
// Never throws — returns a result object the scheduler job renders. An empty
// capture (every category failed) is NOT persisted, to keep the trend clean.
export async function captureSnapshot(): Promise<CaptureResult> {
  const startedAt = Date.now();
  const capturedAt = new Date().toISOString();
  const envId = getActiveEnvironmentId();
  const metrics = emptyPostureMetrics();

  try {
    await withFalconMcpClient(async (mcp) => {
        const settled = await Promise.allSettled([
          captureDetections(mcp),
          captureVulns(mcp),
          captureCoverage(mcp),
          captureIdentity(mcp),
          capturePrevention(mcp),
          captureDataProtection(mcp),
          captureCases(mcp),
        ]);
        for (const s of settled) {
          if (s.status === "fulfilled") {
            Object.assign(metrics, s.value);
          } else {
            console.warn(
              "[posture] category capture failed:",
              s.reason instanceof Error ? s.reason.message : String(s.reason),
            );
          }
        }
    });
  } catch (err) {
    // Failed to open the Falcon client at all (missing creds / server down).
    return {
      ok: false,
      envId,
      capturedAt,
      captureMs: Date.now() - startedAt,
      partial: true,
      metricsWritten: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const captureMs = Date.now() - startedAt;
  if (getActiveEnvironmentId() !== envId) {
    return { ok: false, envId, capturedAt, captureMs, partial: true, metricsWritten: 0, error: "The active environment changed, so nothing was recorded." };
  }
  const partial = metricsArePartial(metrics);
  const metricsWritten = countNonNull(metrics);

  if (metricsWritten === 0) {
    return {
      ok: false,
      envId,
      capturedAt,
      captureMs,
      partial: true,
      metricsWritten: 0,
      error: "No posture categories could be captured (check Falcon connection and scopes).",
    };
  }

  const inserted = insertSnapshot(metrics, { capturedAt, envId, captureMs, partial });
  if (!inserted.ok) {
    return { ok: false, envId, capturedAt, captureMs, partial, metricsWritten, error: inserted.error };
  }

  return { ok: true, envId, capturedAt, captureMs, partial, metricsWritten };
}
