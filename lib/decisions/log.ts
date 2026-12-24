// Builds the decision log: what was proposed, what the person decided and what
// happened. Pure. lib/decisions/load.ts reads the stored records for it.

import { describeApproval } from "@/lib/chat/describe-approval";
import type { Confidence, PlanStatus, PlanStep, StepResult, Verdict } from "@/lib/investigations/types";
import { isPreview } from "./outcome";

/** confirmed: Falcon was read again and shows it. sent: Falcon accepted it.
 *  returned: the call came back without an error, and nothing was re-read. */
export type ChangeStatus =
  | "confirmed"
  | "sent"
  | "already_done"
  | "returned"
  | "preview"
  | "partial"
  | "failed"
  | "unknown"
  | "not_run"
  | "running"
  | "left_out"
  | "refused";

export type Change = {
  title: string;
  /** What it was aimed at, or the settings it was asked to run with. */
  target?: string;
  facts?: Array<{ label: string; value: string }>;
  status: ChangeStatus;
  detail?: string;
};

export type Source = "investigation" | "today" | "chat" | "response";
export type Answer = "approved" | "refused" | "unanswered" | "verdict" | "open";
export type Result = "confirmed" | "accepted" | "problem" | "none";

export type Decision = {
  id: string;
  at: number;
  source: Source;
  title: string;
  host?: { aid?: string; hostname?: string };
  /** Page that shows the full record. */
  href?: string;
  /** What the AI proposed. Null when the operator decided without one. */
  proposal: {
    verdict?: Verdict;
    confidence?: Confidence;
    headline?: string;
    /** Eyas lowered the AI's own verdict, and why. */
    loweredFrom?: Verdict;
    loweredWhy?: string;
  } | null;
  answer: Answer;
  verdict?: Verdict;
  /** The operator's verdict was the AI's. Null when there's nothing to compare. */
  agreed: boolean | null;
  note?: string;
  changes: Change[];
  result: Result;
};

export type InvestigationRecord = {
  id: string;
  title: string;
  aid?: string;
  hostname?: string;
  createdAt: number;
  status: string;
  report: {
    headline: string;
    verdict: Verdict;
    confidence: Confidence;
    downgradedFrom?: Verdict;
    downgradeReason?: string;
  } | null;
  events: Array<{ id: number; at: number; kind: string; detail: Record<string, unknown> }>;
  plans: Array<{
    id: string;
    hash: string;
    status: PlanStatus;
    steps: PlanStep[];
    approvedStepIds: string[] | null;
    results: StepResult[];
    approvedAt: number | null;
    /** A follow-up that carried the verdict to matching detections. */
    matching: boolean;
  }>;
};

export type ApprovalRecord = {
  toolUseId: string;
  at: number;
  source: "chat" | "response";
  tool: string;
  input: Record<string, unknown>;
  answer: "allow" | "deny" | "timeout";
  /** Null when the call never came back. */
  outcome: { status: "returned" | "partial" | "failed"; detail?: string } | null;
  aid?: string;
  href?: string;
};

const PROBLEM: ReadonlySet<ChangeStatus> = new Set(["failed", "unknown", "partial", "not_run"]);

export function resultOf(changes: Change[]): Result {
  if (changes.some((c) => PROBLEM.has(c.status))) return "problem";
  const did = changes.filter((c) => !["left_out", "refused", "preview", "running"].includes(c.status));
  if (did.length === 0) return "none";
  return did.every((c) => c.status === "confirmed" || c.status === "already_done") ? "confirmed" : "accepted";
}

const verdictOf = (steps: PlanStep[]): Verdict | undefined => {
  const tags = steps.find((s) => s.kind === "resolve_detections")?.args.add_tags;
  return Array.isArray(tags) ? (tags[0] as Verdict | undefined) : undefined;
};

function planChanges(plan: InvestigationRecord["plans"][number]): Change[] {
  return plan.steps.map((s) => {
    // D1, D2 … only mean something inside the investigation.
    const base = { title: s.title, target: /^D\d+\b/.test(s.target ?? "") ? undefined : s.target };
    if (!plan.approvedStepIds?.includes(s.id)) return { ...base, status: "left_out" };
    const r = plan.results.find((x) => x.stepId === s.id);
    if (r) return { ...base, status: r.status, detail: r.detail };
    if (plan.status === "executing") return { ...base, status: "running" };
    return { ...base, status: "unknown", detail: "Eyas stopped before this finished, so it may or may not have taken effect." };
  });
}

/** Everything decided about one investigation, oldest first. A verdict and the
 *  approval that carries it out are one decision. */
export function investigationDecisions(rec: InvestigationRecord): Decision[] {
  const proposal: Decision["proposal"] = rec.report && {
    verdict: rec.report.verdict,
    confidence: rec.report.confidence,
    headline: rec.report.headline,
    ...(rec.report.downgradedFrom ? { loweredFrom: rec.report.downgradedFrom, loweredWhy: rec.report.downgradeReason } : {}),
  };
  const base = {
    source: rec.report ? ("investigation" as const) : ("today" as const),
    title: rec.title,
    host: rec.aid || rec.hostname ? { aid: rec.aid, hostname: rec.hostname } : undefined,
    href: rec.report ? `/investigations/${rec.id}` : undefined,
    proposal,
  };
  const agrees = (v: Verdict | undefined) => (proposal?.verdict && v ? proposal.verdict === v : null);

  const out: Array<Decision & { planned?: boolean; settled?: boolean }> = [];
  const approved = rec.plans.filter((p) => p.approvedAt !== null).sort((a, b) => a.approvedAt! - b.approvedAt!);
  for (const e of [...rec.events].sort((a, b) => a.id - b.id)) {
    const last = out.at(-1);
    if (e.kind === "decided") {
      const verdict = e.detail.verdict as Verdict;
      const note = typeof e.detail.note === "string" ? e.detail.note : undefined;
      // Approving a plan records its verdict straight afterwards.
      if (last?.planned && !last.settled && last.verdict === verdict) {
        last.settled = true;
        last.note = note ?? last.note;
        continue;
      }
      out.push({ ...base, id: `${rec.id}:${e.id}`, at: e.at, answer: "verdict", verdict, agreed: agrees(verdict), note, changes: [], result: "none" });
      continue;
    }
    if (e.kind !== "plan_approved") continue;
    const i = approved.findIndex((p) => p.hash === e.detail.hash);
    if (i < 0) continue;
    const [plan] = approved.splice(i, 1);
    const verdict = verdictOf(plan.steps.filter((s) => plan.approvedStepIds?.includes(s.id)));
    const changes = planChanges(plan);
    // A verdict given first, then carried out by this plan.
    const earlier = last && !last.planned && verdict && last.verdict === verdict && !plan.matching ? out.pop() : undefined;
    out.push({
      ...base,
      id: `${rec.id}:${e.id}`,
      at: e.at,
      title: plan.matching ? `${rec.title}, more of the same` : rec.title,
      answer: "approved",
      verdict,
      agreed: plan.matching ? null : agrees(verdict),
      proposal: plan.matching ? null : proposal,
      note: earlier?.note,
      changes,
      result: resultOf(changes),
      planned: !plan.matching,
      settled: Boolean(earlier),
    });
  }
  if (out.length === 0 && rec.report) {
    const at = rec.events.find((e) => e.kind === "report")?.at ?? rec.createdAt;
    return [{ ...base, id: rec.id, at, answer: "open", agreed: null, changes: [], result: "none" }];
  }
  return out.map(({ planned: _p, settled: _s, ...d }) => d);
}

export function approvalDecision(a: ApprovalRecord, hostname: (aid: string) => string | undefined): Decision {
  const d = describeApproval({ name: a.tool, input: a.input });
  const known = d.title !== "This will modify your Falcon tenant";
  const facts = d.rows.map(({ label, value }) => ({ label, value: value.length > 400 ? `${value.slice(0, 399)}…` : value }));
  const ids = [a.input.device_ids, a.input.ids, a.input.device_id].flat().filter((x): x is string => typeof x === "string" && /^[0-9a-f]{32}$/i.test(x));
  const aid = a.aid ?? (new Set(ids).size === 1 ? ids[0].toLowerCase() : undefined);
  const status: ChangeStatus =
    a.answer !== "allow" ? "refused" : !a.outcome ? "unknown" : a.outcome.status !== "returned" ? a.outcome.status : isPreview(a.tool, a.input) ? "preview" : "returned";
  const changes: Change[] = [
    {
      title: known ? d.title : a.tool.replace(/^(falcon|extras)_/, "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()),
      facts: known ? facts : undefined,
      status,
      detail: a.outcome?.detail ?? (status === "unknown" ? "Eyas stopped before the answer came back, so it may or may not have taken effect." : undefined),
    },
  ];
  const tags = a.tool === "falcon_update_detections" && Array.isArray(a.input.add_tags) ? (a.input.add_tags as unknown[]) : [];
  return {
    id: a.toolUseId,
    at: a.at,
    source: a.source,
    title: changes[0].title,
    host: aid ? { aid, hostname: hostname(aid) } : undefined,
    href: a.href,
    proposal: {},
    answer: a.answer === "allow" ? "approved" : a.answer === "deny" ? "refused" : "unanswered",
    verdict: tags.find((t): t is Verdict => t === "true_positive" || t === "false_positive"),
    agreed: null,
    changes,
    result: resultOf(changes),
  };
}

// ---- words ----------------------------------------------------------------

export const SOURCE_LABEL: Record<Source, string> = {
  investigation: "Investigation",
  today: "Today",
  chat: "Conversation",
  response: "Incident response",
};

export const ANSWER_LABEL: Record<Answer, string> = {
  approved: "Approved",
  refused: "Refused",
  unanswered: "Not answered",
  verdict: "Verdict only",
  open: "Not decided yet",
};

export const STATUS_LABEL: Record<ChangeStatus, string> = {
  confirmed: "Falcon confirmed it",
  sent: "Falcon accepted it",
  already_done: "Already that way",
  returned: "No error returned",
  preview: "Preview, nothing changed",
  partial: "Partly done",
  failed: "Failed",
  unknown: "Unclear",
  not_run: "Not run",
  running: "Running now",
  left_out: "Not approved",
  refused: "Not run",
};

export const VERDICT_WORD: Record<Verdict, string> = {
  true_positive: "True positive",
  false_positive: "False positive",
  inconclusive: "Inconclusive",
};

// ---- export ---------------------------------------------------------------

/** Spreadsheets run a cell that starts with one of these as a formula, and
 *  names and command lines in here can come from an attacker. */
export function csvCell(v: string): string {
  const safe = /^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const HEAD = ["When (UTC)", "Where", "What", "Host", "Host ID", "AI proposed", "AI confidence", "Lowered from", "Decision", "Your verdict", "Same as the AI", "Note", "Change", "Details", "Result", "Result details"];

/** One line per change, so each has its own result. */
export function toCsv(list: Decision[]): string {
  const word = (v?: Verdict) => (v ? VERDICT_WORD[v] : "");
  const lines = list.flatMap((d) => {
    const lead = [
      new Date(d.at).toISOString(),
      SOURCE_LABEL[d.source],
      d.title,
      d.host?.hostname ?? "",
      d.host?.aid ?? "",
      d.proposal ? word(d.proposal.verdict) || "This change" : "Nothing",
      d.proposal?.confidence ?? "",
      word(d.proposal?.loweredFrom),
      ANSWER_LABEL[d.answer],
      word(d.verdict),
      d.agreed === null ? "" : d.agreed ? "Yes" : "No",
      d.note ?? "",
    ];
    const changes = d.changes.length > 0 ? d.changes : [null];
    return changes.map((c) => [
      ...lead,
      c?.title ?? "",
      c ? [c.target, ...(c.facts ?? []).map((f) => `${f.label}: ${f.value}`)].filter(Boolean).join("; ") : "",
      c ? STATUS_LABEL[c.status] : "Nothing changed in Falcon",
      c?.detail ?? "",
    ]);
  });
  // The mark at the start is how Excel knows the file is UTF-8.
  return `\uFEFF${[HEAD, ...lines].map((l) => l.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
