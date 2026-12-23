import "server-only";
import { randomUUID } from "node:crypto";
import { rawDb } from "@/lib/db/client";
import type { Decided } from "./matching";
import { MATCHING_STEP, PLAN_TTL_MS, planHash } from "./plan";
import { fingerprints } from "./subjects";
import type {
  EvidenceItem,
  HostFacts,
  InvestigationDetail,
  InvestigationEvent,
  InvestigationStatus,
  InvestigationSummary,
  PlanStatus,
  PlanStep,
  PlanView,
  Precedent,
  QuickVerdict,
  Report,
  StepResult,
  Subject,
  TrackRecord,
  Verdict,
} from "./types";

// Durable storage for investigations. Every read takes the tenant id, so one
// tenant's investigations never show up under another.

type Row = {
  id: string;
  env_id: string;
  subject_key: string;
  title: string;
  status: InvestigationStatus;
  phase: string;
  subject_json: string;
  host_json: string | null;
  report_json: string | null;
  error: string | null;
  decision: Verdict | null;
  decision_note: string | null;
  decided_at: number | null;
  created_at: number;
  updated_at: number;
};

type PlanRow = {
  id: string;
  investigation_id: string;
  hash: string;
  status: PlanStatus;
  steps_json: string;
  approved_step_ids_json: string | null;
  results_json: string;
  created_at: number;
  approved_at: number | null;
};

const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

export function addEvent(id: string, kind: string, detail: Record<string, unknown> = {}): void {
  rawDb()
    .prepare("INSERT INTO investigation_events (investigation_id, at, kind, detail_json) VALUES (?, ?, ?, ?)")
    .run(id, Date.now(), kind, JSON.stringify(detail));
}

/** Call inside a transaction. */
function insertRow(envId: string, subject: Subject, status: "running" | "ready", phase: string): string {
  const id = newId("inv");
  const now = Date.now();
  // A new look at the same subject retires any plan still waiting on an old one.
  rawDb()
    .prepare(
      `UPDATE investigation_plans SET status = 'superseded' WHERE status = 'proposed' AND investigation_id IN
       (SELECT id FROM investigations WHERE env_id = ? AND subject_key = ?)`,
    )
    .run(envId, subject.key);
  rawDb()
    .prepare(
      `INSERT INTO investigations (id, env_id, subject_key, title, status, phase, subject_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, envId, subject.key, subject.title, status, phase, JSON.stringify(subject), now, now);
  const fp = rawDb().prepare(
    "INSERT OR IGNORE INTO investigation_fingerprints (investigation_id, env_id, value) VALUES (?, ?, ?)",
  );
  for (const v of fingerprints(subject)) fp.run(id, envId, v);
  return id;
}

export function createInvestigation(envId: string, subject: Subject): string {
  return rawDb().transaction(() => {
    const id = insertRow(envId, subject, "running", "Starting");
    addEvent(id, "started", { detections: subject.detections.length });
    return id;
  })();
}

/** Record a verdict the operator gave without an investigation, with the plan
 *  that carries it out. It is never `running`: there is no run to interrupt. */
export function createDecision(
  envId: string,
  subject: Subject,
  verdict: Verdict,
  steps: PlanStep[],
): { id: string; planId: string; hash: string } | null {
  return rawDb().transaction(() => {
    const id = insertRow(envId, subject, "ready", "");
    decide(id, envId, verdict, "", null);
    const plan = insertPlan(id, envId, steps);
    return plan && { id, ...plan };
  })();
}

export function setPhase(id: string, phase: string): void {
  rawDb().prepare("UPDATE investigations SET phase = ?, updated_at = ? WHERE id = ?").run(phase, Date.now(), id);
}

export function setHost(id: string, host: HostFacts): void {
  rawDb().prepare("UPDATE investigations SET host_json = ? WHERE id = ?").run(JSON.stringify(host), id);
}

export function addEvidence(id: string, e: EvidenceItem): void {
  rawDb()
    .prepare(
      `INSERT INTO investigation_evidence (investigation_id, ref, tool, input_json, output, is_error, duration_ms, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, e.ref, e.tool, JSON.stringify(e.input ?? {}), e.output, e.isError ? 1 : 0, e.durationMs, e.at);
}

/** End a run that produced no report. Only a running one can end this way. */
export function endWithoutReport(id: string, status: "failed" | "stopped", error: string | null): void {
  const r = rawDb()
    .prepare("UPDATE investigations SET status = ?, error = ?, phase = '', updated_at = ? WHERE id = ? AND status = 'running'")
    .run(status, error, Date.now(), id);
  if (r.changes) addEvent(id, status, error ? { error } : {});
}

function insertPlan(id: string, envId: string, steps: PlanStep[]): { planId: string; hash: string } | null {
  rawDb()
    .prepare("UPDATE investigation_plans SET status = 'superseded' WHERE investigation_id = ? AND status = 'proposed'")
    .run(id);
  if (steps.length === 0) return null;
  const planId = newId("plan");
  const hash = planHash(id, envId, steps);
  rawDb()
    .prepare(
      `INSERT INTO investigation_plans (id, investigation_id, hash, status, steps_json, created_at)
       VALUES (?, ?, ?, 'proposed', ?, ?)`,
    )
    .run(planId, id, hash, JSON.stringify(steps), Date.now());
  return { planId, hash };
}

export function finishWithReport(id: string, envId: string, report: Report, steps: PlanStep[]): void {
  rawDb().transaction(() => {
    const r = rawDb()
      .prepare(
        "UPDATE investigations SET status = 'ready', phase = '', report_json = ?, updated_at = ? WHERE id = ? AND status = 'running'",
      )
      .run(JSON.stringify(report), Date.now(), id);
    if (!r.changes) return;
    insertPlan(id, envId, steps);
    addEvent(id, "report", { verdict: report.verdict, confidence: report.confidence, steps: steps.length });
  })();
}

/** Record the operator's verdict. `steps` replaces a plan built for another
 *  verdict; pass null to leave the current plan alone. */
export function decide(id: string, envId: string, verdict: Verdict, note: string, steps: PlanStep[] | null): void {
  rawDb().transaction(() => {
    const now = Date.now();
    rawDb()
      .prepare(
        "UPDATE investigations SET decision = ?, decision_note = ?, decided_at = ?, updated_at = ? WHERE id = ? AND env_id = ?",
      )
      .run(verdict, note || null, now, now, id, envId);
    if (steps) insertPlan(id, envId, steps);
    addEvent(id, "decided", { verdict, ...(note ? { note } : {}) });
  })();
}

/** Claim a plan for execution. Succeeds once: the hash must be the one the
 *  operator saw, and the plan must still be waiting. */
export function claimPlan(id: string, planId: string, hash: string, stepIds: string[]): PlanStep[] | null {
  return rawDb().transaction(() => {
    const now = Date.now();
    const row = rawDb()
      .prepare("SELECT * FROM investigation_plans WHERE id = ? AND investigation_id = ?")
      .get(planId, id) as PlanRow | undefined;
    if (!row || now > row.created_at + PLAN_TTL_MS) return null;
    const steps = (JSON.parse(row.steps_json) as PlanStep[]).filter((s) => stepIds.includes(s.id));
    if (steps.length === 0 || steps.length !== new Set(stepIds).size) return null;
    const r = rawDb()
      .prepare(
        `UPDATE investigation_plans SET status = 'executing', approved_step_ids_json = ?, approved_at = ?
         WHERE id = ? AND hash = ? AND status = 'proposed'`,
      )
      .run(JSON.stringify(steps.map((s) => s.id)), now, planId, hash);
    if (r.changes !== 1) return null;
    addEvent(id, "plan_approved", { hash, steps: steps.map((s) => ({ title: s.title, tool: s.tool, args: s.args })) });
    return steps;
  })();
}

export function recordStep(id: string, planId: string, r: StepResult): void {
  rawDb().transaction(() => {
    const row = rawDb().prepare("SELECT results_json FROM investigation_plans WHERE id = ?").get(planId) as
      | { results_json: string }
      | undefined;
    const results = [...(JSON.parse(row?.results_json ?? "[]") as StepResult[]), r];
    rawDb().prepare("UPDATE investigation_plans SET results_json = ? WHERE id = ?").run(JSON.stringify(results), planId);
    addEvent(id, "step", { ...r });
  })();
}

export function finishPlan(planId: string, status: "done" | "failed"): void {
  rawDb().prepare("UPDATE investigation_plans SET status = ? WHERE id = ? AND status = 'executing'").run(status, planId);
}

/** True for a plan that carried a verdict over to matching detections. */
const IS_MATCHING = `json_extract(steps_json, '$[0].id') = '${MATCHING_STEP}'`;

function planOf(id: string, matching = false): PlanView | null {
  const p = rawDb()
    .prepare(
      `SELECT * FROM investigation_plans WHERE investigation_id = ? AND status != 'superseded' AND ${matching ? "" : "NOT "}${IS_MATCHING}
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(id) as PlanRow | undefined;
  return p ? toPlan(p) : null;
}

function toPlan(p: PlanRow): PlanView {
  return {
    id: p.id,
    hash: p.hash,
    status: p.status,
    steps: JSON.parse(p.steps_json) as PlanStep[],
    approvedStepIds: p.approved_step_ids_json ? (JSON.parse(p.approved_step_ids_json) as string[]) : null,
    results: JSON.parse(p.results_json) as StepResult[],
    createdAt: p.created_at,
    approvedAt: p.approved_at,
    expiresAt: p.created_at + PLAN_TTL_MS,
  };
}

/** The verdict this plan put on detections in Falcon, and which ones. */
function landed(plan: PlanView | null): { verdict: QuickVerdict; ids: Set<string> } | null {
  const step = plan?.steps.find((s) => s.kind === "resolve_detections");
  const result = plan?.results.find((r) => r.stepId === step?.id)?.status;
  if (!step || !(result === "confirmed" || result === "already_done" || result === "sent")) return null;
  const { add_tags: tags, ids } = step.args as { add_tags: QuickVerdict[]; ids: string[] };
  return { verdict: tags[0], ids: new Set(ids) };
}

export function matchingPlan(envId: string, id: string): PlanView | null {
  return rawDb().prepare("SELECT 1 FROM investigations WHERE id = ? AND env_id = ?").get(id, envId) ? planOf(id, true) : null;
}

/** Store the approved follow-up. The caller starts it straight away. */
export const createMatching = (id: string, envId: string, steps: PlanStep[]) =>
  rawDb().transaction(() => insertPlan(id, envId, steps))();

/** Every verdict on this host or identity that reached Falcon, including on
 *  different activity the operator added to a follow-up. */
export function decidedOn(envId: string, subjectKey: string): Decided[] {
  const rows = rawDb()
    .prepare(
      `SELECT i.subject_json, p.* FROM investigation_plans p JOIN investigations i ON i.id = p.investigation_id
       WHERE i.env_id = ? AND i.subject_key = ? AND (NOT ${IS_MATCHING} OR json_extract(steps_json, '$[0].decided') IS NOT NULL) ORDER BY p.created_at DESC LIMIT 200`,
    )
    .all(envId, subjectKey) as Array<PlanRow & { subject_json: string }>;
  return rows.flatMap((r) => {
    const plan = toPlan(r);
    const l = landed(plan);
    if (!l) return [];
    if (plan.steps[0].decided) return [{ verdict: l.verdict, detections: plan.steps[0].decided }];
    const { detections } = JSON.parse(r.subject_json) as Subject;
    return [{ verdict: l.verdict, detections: detections.filter((d) => l.ids.has(d.id)) }];
  });
}

function lastReport(envId: string, subjectKey: string): string | null {
  const r = rawDb()
    .prepare(
      `SELECT id FROM investigations WHERE env_id = ? AND subject_key = ? AND status = 'ready' AND report_json IS NOT NULL
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(envId, subjectKey) as { id: string } | undefined;
  return r?.id ?? null;
}

function summarize(r: Row): InvestigationSummary {
  const subject = JSON.parse(r.subject_json) as Subject;
  const report = r.report_json ? (JSON.parse(r.report_json) as Report) : null;
  const plan = planOf(r.id);
  return {
    id: r.id,
    subjectKey: r.subject_key,
    kind: subject.kind,
    title: r.title,
    status: r.status,
    phase: r.phase,
    headline: report?.headline ?? null,
    followUps: report?.followUps ?? [],
    verdict: report?.verdict ?? null,
    confidence: report?.confidence ?? null,
    severity: subject.severity,
    detectionCount: subject.detections.length + (subject.repeats ?? 0),
    decision: r.decision,
    decidedAt: r.decided_at,
    planStatus: plan?.status ?? null,
    planProblem:
      plan?.status === "interrupted"
        ? "Eyas restarted partway through. Check Falcon for what took effect."
        : plan?.status === "failed"
          ? (plan.results.find((x) => x.status === "failed" || x.status === "unknown")?.detail ?? "The change stopped before it finished.")
          : null,
    recorded: r.decision && landed(plan)?.verdict === r.decision ? (r.decision as QuickVerdict) : null,
    manual: r.status === "ready" && !report,
    reportId: r.status === "ready" && !report ? lastReport(r.env_id, r.subject_key) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** The current investigation per host or identity, newest first. A stopped or
 *  failed re-run doesn't hide an earlier result. */
export function latestBySubject(envId: string, limit = 200): Array<{ summary: InvestigationSummary; subject: Subject }> {
  const rows = rawDb()
    .prepare(
      `SELECT * FROM (
         SELECT i.*, ROW_NUMBER() OVER (PARTITION BY subject_key ORDER BY status IN ('stopped', 'failed'), created_at DESC, rowid DESC) AS rn
         FROM investigations i WHERE env_id = ?
       ) WHERE rn = 1 ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(envId, limit) as Row[];
  return rows.map((r) => ({ summary: summarize(r), subject: JSON.parse(r.subject_json) as Subject }));
}

/** One subject's investigations and decisions, newest first. */
export function listForSubject(envId: string, subjectKey: string, limit = 20): InvestigationSummary[] {
  const rows = rawDb()
    .prepare("SELECT * FROM investigations WHERE env_id = ? AND subject_key = ? ORDER BY created_at DESC, rowid DESC LIMIT ?")
    .all(envId, subjectKey, limit) as Row[];
  return rows.map(summarize);
}

export function getInvestigation(envId: string, id: string): InvestigationDetail | null {
  const r = rawDb().prepare("SELECT * FROM investigations WHERE id = ? AND env_id = ?").get(id, envId) as Row | undefined;
  if (!r) return null;
  const evidence = rawDb()
    .prepare("SELECT * FROM investigation_evidence WHERE investigation_id = ? ORDER BY id")
    .all(id) as Array<{ ref: string; tool: string; input_json: string; output: string; is_error: number; duration_ms: number; at: number }>;
  const events = rawDb()
    .prepare("SELECT id, at, kind, detail_json FROM investigation_events WHERE investigation_id = ? ORDER BY id")
    .all(id) as Array<{ id: number; at: number; kind: string; detail_json: string }>;
  const subject = JSON.parse(r.subject_json) as Subject;
  return {
    ...summarize(r),
    subject,
    host: r.host_json ? (JSON.parse(r.host_json) as HostFacts) : null,
    report: r.report_json ? (JSON.parse(r.report_json) as Report) : null,
    error: r.error,
    decisionNote: r.decision_note,
    evidence: evidence.map((e) => ({
      ref: e.ref,
      tool: e.tool,
      input: JSON.parse(e.input_json) as unknown,
      output: e.output,
      isError: e.is_error === 1,
      durationMs: e.duration_ms,
      at: e.at,
    })),
    plan: planOf(id),
    events: events.map(
      (e): InvestigationEvent => ({ id: e.id, at: e.at, kind: e.kind, detail: JSON.parse(e.detail_json) as Record<string, unknown> }),
    ),
    precedents: findPrecedents(envId, subject, id, r.created_at),
  };
}

export function runningFor(envId: string, subjectKey: string): string | null {
  const r = rawDb()
    .prepare("SELECT id FROM investigations WHERE env_id = ? AND subject_key = ? AND status = 'running'")
    .get(envId, subjectKey) as { id: string } | undefined;
  return r?.id ?? null;
}

/** An approved plan for this subject is being carried out right now. */
export function isApplying(envId: string, subjectKey: string): boolean {
  return Boolean(
    rawDb()
      .prepare(
        `SELECT 1 FROM investigation_plans p JOIN investigations i ON i.id = p.investigation_id
         WHERE i.env_id = ? AND i.subject_key = ? AND p.status = 'executing' LIMIT 1`,
      )
      .get(envId, subjectKey),
  );
}

/** Runs and plans the current process isn't working on were cut off by a
 *  restart. Say so instead of showing them as live forever. */
export function markInterrupted(isLive: (id: string) => boolean): void {
  const runs = rawDb().prepare("SELECT id FROM investigations WHERE status = 'running'").all() as Array<{ id: string }>;
  for (const { id } of runs) {
    if (!isLive(id)) endWithoutReport(id, "failed", "The run was interrupted when Eyas restarted.");
  }
  const plans = rawDb()
    .prepare("SELECT id, investigation_id FROM investigation_plans WHERE status = 'executing'")
    .all() as Array<{ id: string; investigation_id: string }>;
  for (const p of plans) {
    if (isLive(p.id)) continue;
    rawDb().prepare("UPDATE investigation_plans SET status = 'interrupted' WHERE id = ?").run(p.id);
    addEvent(p.investigation_id, "plan_interrupted");
  }
}

/** Finished investigations still waiting for a verdict, newest first. Same rule
 *  as Today's "Ready for your decision", without reading whole records. */
export function listUndecided(envId: string): Array<{ id: string; subjectKey: string; title: string; headline: string | null }> {
  return rawDb()
    .prepare(
      `SELECT id, subject_key AS subjectKey, title, json_extract(report_json, '$.headline') AS headline FROM (
         SELECT i.*, ROW_NUMBER() OVER (PARTITION BY subject_key ORDER BY status IN ('stopped', 'failed'), created_at DESC, rowid DESC) AS rn
         FROM investigations i WHERE env_id = ?
       ) WHERE rn = 1 AND status = 'ready' AND decision IS NULL ORDER BY updated_at DESC LIMIT 50`,
    )
    .all(envId) as Array<{ id: string; subjectKey: string; title: string; headline: string | null }>;
}

/** How the operator had decided investigations that share a fingerprint, as of
 *  `before`. Only operator decisions count, never the agent's own proposals. */
export function findPrecedents(envId: string, subject: Subject, excludeId = "", before = Date.now()): Precedent[] {
  const values = fingerprints(subject);
  if (values.length === 0) return [];
  const rows = rawDb()
    .prepare(
      `SELECT DISTINCT i.id, i.title, i.decision, i.decided_at, substr(f.value, 1, 4) AS prefix
       FROM investigation_fingerprints f JOIN investigations i ON i.id = f.investigation_id
       WHERE f.env_id = ? AND f.value IN (${values.map(() => "?").join(",")})
         AND i.decision IS NOT NULL AND i.id != ? AND i.decided_at <= ?
         -- A verdict from Today that never reached Falcon is retried, so it would count twice.
         AND NOT (i.report_json IS NULL AND EXISTS (
           SELECT 1 FROM investigation_plans p WHERE p.investigation_id = i.id AND p.status IN ('failed', 'interrupted') AND NOT ${IS_MATCHING}))
       ORDER BY i.decided_at DESC`,
    )
    .all(envId, ...values, excludeId, before) as Array<{ id: string; title: string; decision: Verdict; prefix: string }>;
  const out: Precedent[] = [];
  for (const [prefix, basis] of [["cmd:", "command"], ["file", "file_technique"]] as const) {
    const hits = rows.filter((r) => r.prefix === prefix);
    if (hits.length === 0) continue;
    const count = (v: Verdict) => hits.filter((h) => h.decision === v).length;
    out.push({
      basis,
      total: hits.length,
      truePositive: count("true_positive"),
      falsePositive: count("false_positive"),
      inconclusive: count("inconclusive"),
      latestId: hits[0].id,
      latestTitle: hits[0].title,
    });
  }
  return out;
}

/** How often the operator agreed with a definite proposed verdict. The
 *  verdict on screen is scored, so one Eyas lowered to inconclusive isn't. */
export function trackRecord(envId: string): TrackRecord {
  const rows = rawDb()
    .prepare("SELECT decision, report_json FROM investigations WHERE env_id = ? AND decision IS NOT NULL AND report_json IS NOT NULL")
    .all(envId) as Array<{ decision: Verdict; report_json: string }>;
  const out: TrackRecord = { decided: 0, agreed: 0, missedThreats: 0 };
  for (const r of rows) {
    const report = JSON.parse(r.report_json) as Report;
    if (report.verdict === "inconclusive" || r.decision === "inconclusive") continue;
    out.decided += 1;
    if (report.verdict === r.decision) out.agreed += 1;
    else if (report.verdict === "false_positive") out.missedThreats += 1;
  }
  return out;
}
