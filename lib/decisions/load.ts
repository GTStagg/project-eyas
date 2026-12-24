import "server-only";
import { listRecords, recordBasenameFor } from "@/lib/chat/ir-run-record";
import { rawDb } from "@/lib/db/client";
import { MATCHING_STEP } from "@/lib/investigations/plan";
import type { PlanStatus, PlanStep, Report, StepResult } from "@/lib/investigations/types";
import { settleInterrupted } from "@/lib/investigations/runner";
import { approvalDecision, investigationDecisions, type ApprovalRecord, type Decision, type InvestigationRecord } from "./log";
import { outcomeOf } from "./outcome";

/** Enough for months of use. Past it, the page says the oldest are left out. */
const MAX = 2000;

export type DecisionLog = {
  decisions: Decision[];
  /** Older ones in the same period didn't fit. */
  more: boolean;
};

const obj = (s: string) => JSON.parse(s) as Record<string, unknown>;

/** Everything decided in one environment since a time, newest first. */
export async function loadDecisions(envId: string, since: number): Promise<DecisionLog> {
  settleInterrupted();
  const names = new Map(
    (
      rawDb()
        .prepare(
          `SELECT json_extract(subject_json, '$.aid') AS aid, json_extract(subject_json, '$.hostname') AS hostname FROM investigations
           WHERE env_id = ? AND aid IS NOT NULL AND hostname IS NOT NULL GROUP BY aid`,
        )
        .all(envId) as Array<{ aid: string; hostname: string }>
    ).map((r) => [r.aid.toLowerCase(), r.hostname]),
  );
  const hostname = (aid: string) => names.get(aid.toLowerCase());
  const responses = await responseApprovals(envId, since);
  const run = new Map(responses.map((a) => [a.toolUseId, a]));
  // An approval in an incident response is in both records. This one has how
  // it ended, the other has which response it was part of.
  const chat = chatApprovals(envId, since).map((a): ApprovalRecord => {
    const r = run.get(a.toolUseId);
    return r ? { ...a, source: "response", aid: r.aid, href: r.href } : a;
  });
  const seen = new Set(chat.map((a) => a.toolUseId));
  const older = responses.filter((a) => !seen.has(a.toolUseId));
  const all = [...investigations(envId, since).flatMap(investigationDecisions), ...[...chat, ...older].map((a) => approvalDecision(a, hostname))]
    .filter((d) => d.at >= since)
    .sort((a, b) => b.at - a.at);
  return { decisions: all.slice(0, MAX), more: all.length > MAX };
}

/** Read as stored, so a plan or verdict that was replaced later still counts. */
function investigations(envId: string, since: number): InvestigationRecord[] {
  const db = rawDb();
  const rows = db
    .prepare(
      `SELECT id, title, status, report_json, created_at, json_extract(subject_json, '$.aid') AS aid, json_extract(subject_json, '$.hostname') AS hostname
       FROM investigations i WHERE env_id = ? AND EXISTS (SELECT 1 FROM investigation_events e WHERE e.investigation_id = i.id AND e.at >= ?)
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(envId, since, MAX) as Array<{
    id: string;
    title: string;
    status: string;
    report_json: string | null;
    created_at: number;
    aid: string | null;
    hostname: string | null;
  }>;
  const eventsOf = db.prepare(
    "SELECT id, at, kind, detail_json FROM investigation_events WHERE investigation_id = ? AND kind IN ('decided', 'plan_approved', 'report') ORDER BY id",
  );
  const plansOf = db.prepare(
    "SELECT id, hash, status, steps_json, approved_step_ids_json, results_json, approved_at FROM investigation_plans WHERE investigation_id = ? AND approved_at IS NOT NULL",
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    aid: r.aid ?? undefined,
    hostname: r.hostname ?? undefined,
    createdAt: r.created_at,
    report: r.report_json ? (JSON.parse(r.report_json) as Report) : null,
    events: (eventsOf.all(r.id) as Array<{ id: number; at: number; kind: string; detail_json: string }>).map((e) => ({
      id: e.id,
      at: e.at,
      kind: e.kind,
      detail: obj(e.detail_json),
    })),
    plans: (
      plansOf.all(r.id) as Array<{
        id: string;
        hash: string;
        status: PlanStatus;
        steps_json: string;
        approved_step_ids_json: string | null;
        results_json: string;
        approved_at: number;
      }>
    ).map((p) => {
      const steps = JSON.parse(p.steps_json) as PlanStep[];
      return {
        id: p.id,
        hash: p.hash,
        status: p.status,
        steps,
        approvedStepIds: p.approved_step_ids_json ? (JSON.parse(p.approved_step_ids_json) as string[]) : null,
        results: JSON.parse(p.results_json) as StepResult[],
        approvedAt: p.approved_at,
        matching: steps[0]?.id === MATCHING_STEP,
      };
    }),
  }));
}

function chatApprovals(envId: string, since: number): ApprovalRecord[] {
  const rows = rawDb()
    .prepare("SELECT tool_use_id, at, kind, tool, detail_json FROM chat_approvals WHERE env_id = ? AND at >= ? ORDER BY id DESC LIMIT ?")
    .all(envId, since, MAX * 2) as Array<{ tool_use_id: string; at: number; kind: string; tool: string; detail_json: string }>;
  const results = new Map<string, ApprovalRecord["outcome"]>();
  for (const r of rows) if (r.kind === "result") results.set(r.tool_use_id, obj(r.detail_json) as ApprovalRecord["outcome"]);
  return rows
    .filter((r) => r.kind === "answer")
    .map((r) => {
      const d = obj(r.detail_json) as { answer: ApprovalRecord["answer"]; input: Record<string, unknown> };
      return { toolUseId: r.tool_use_id, at: r.at, source: "chat", tool: r.tool, input: d.input ?? {}, answer: d.answer, outcome: results.get(r.tool_use_id) ?? null };
    });
}

/** Incident responses keep their own record, from before the log existed too. */
async function responseApprovals(envId: string, since: number): Promise<ApprovalRecord[]> {
  return (await listRecords(envId)).flatMap((run) =>
    run.turns.flatMap((t) =>
      t.toolCalls
        .filter((c) => c.approval !== "none" && c.ts >= since)
        .map((c) => ({
          toolUseId: c.id,
          at: c.ts,
          source: "response" as const,
          tool: c.name,
          input: (c.input ?? {}) as Record<string, unknown>,
          answer: c.approval as ApprovalRecord["answer"],
          outcome: c.approval === "allow" && c.result ? outcomeOf(c.result.contentExcerpt, c.result.isError) : null,
          aid: run.aid,
          href: `/ir-runs/${encodeURIComponent(recordBasenameFor(run.aid, run.startedAt))}`,
        })),
    ),
  );
}
