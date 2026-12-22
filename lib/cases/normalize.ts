// Turns a raw Falcon case record into the row the /cases table renders.

type RawCase = Record<string, unknown>;

export type CaseRow = {
  id: string;
  reference_id?: string;
  name: string;
  status: string;
  severity: number;
  created_timestamp?: string;
  updated_timestamp?: string;
  assigned_to_name?: string;
  description?: string;
  tags: string[];
  alert_evidence_count: number;
  event_evidence_count: number;
};

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const get = (o: RawCase, path: string): unknown => {
  let cur: unknown = o;
  for (const p of path.split(".")) {
    if (cur && typeof cur === "object" && p in (cur as RawCase)) {
      cur = (cur as RawCase)[p];
    } else return undefined;
  }
  return cur;
};
// Upstream `entities_cases_post_v2` returns evidence as
// `evidence.alerts.records[]` / `evidence.events.records[]`, NOT flat arrays.
// Walk the nested shape but stay tolerant of older/agent-path projections that
// already flattened it.
const countEvidence = (c: RawCase, kind: string): number => {
  const ev = c.evidence as RawCase | undefined;
  const bucket = ev?.[kind];
  if (Array.isArray(bucket)) return bucket.length;
  if (bucket && typeof bucket === "object") {
    const records = (bucket as RawCase).records;
    if (Array.isArray(records)) return records.length;
  }
  const flat = c[kind];
  return Array.isArray(flat) ? flat.length : 0;
};

export function normalizeCase(c: RawCase): CaseRow | null {
  const id = str(c.id);
  if (!id) return null;
  return {
    id,
    reference_id: str(c.reference_id),
    name: str(c.name) ?? "(untitled case)",
    status: str(c.status) ?? "unknown",
    severity: num(c.severity) ?? 0,
    created_timestamp: str(c.created_timestamp),
    updated_timestamp: str(c.updated_timestamp),
    assigned_to_name:
      str(c.assigned_to_name) ??
      // The API returns the assignee as { uuid, email, full_name }.
      str(get(c, "assigned_to.full_name")) ??
      str(get(c, "assigned_to.email")) ??
      str(get(c, "assigned_to.uuid")) ??
      str(c.assigned_to),
    description: str(c.description),
    tags: Array.isArray(c.tags) ? c.tags.filter((t): t is string => typeof t === "string") : [],
    alert_evidence_count: countEvidence(c, "alerts"),
    event_evidence_count: countEvidence(c, "events"),
  };
}
