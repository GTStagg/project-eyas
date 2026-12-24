// Shared shapes for investigations. Types only, so client components can import
// them without pulling in server code.

import type { SpreadAnchor } from "@/lib/spread";

export type Verdict = "true_positive" | "false_positive" | "inconclusive";
/** What can be decided on Today without an investigation. */
export type QuickVerdict = Exclude<Verdict, "inconclusive">;
export type Confidence = "high" | "medium" | "low";

export type SubjectDetection = {
  /** Short label the agent uses instead of the id: D1, D2, … */
  label: string;
  /** Falcon composite id. Never supplied by the agent. */
  id: string;
  name: string;
  severity: number;
  severityName: string;
  status: string;
  tactic?: string;
  technique?: string;
  techniqueId?: string;
  cmdline?: string;
  filename?: string;
  filepath?: string;
  sha256?: string;
  user?: string;
  /** The host, when the subject isn't one. */
  host?: string;
  disposition?: string;
  createdAt?: string;
  /** The verdict already on it in Falcon, so there is nothing left to decide. */
  recorded?: QuickVerdict;
};

export type Subject = {
  /** Stable key for the entity: host:<aid>, identity:<user> or detection:<id>. */
  key: string;
  kind: "host" | "identity" | "detection";
  title: string;
  aid?: string;
  hostname?: string;
  user?: string;
  platform?: string;
  contained: boolean;
  score: number;
  severity: number;
  severityName: string;
  reasons: string[];
  newestAt?: string;
  detections: SubjectDetection[];
  /** Open detections beyond the per-subject cap. The agent doesn't see these
   *  and no plan can touch them. */
  omitted: number;
  /** Decided from the timeline: repeats of the listed ones, also covered. */
  repeats?: number;
  /** Open ones on this host with no verdict yet, listed or not. */
  undecided?: number;
  /** Open ones confirmed as a real threat in Falcon, so not dealt with yet. */
  confirmed?: number;
  /** One of each kind of those, because `detections` may not have room. */
  threats?: Array<Pick<SubjectDetection, "name" | "tactic" | "user">>;
};

export type HostFacts = {
  status?: string;
  role?: string;
  lastSeen?: string;
  os?: string;
  rtrState?: string;
};

export type Citation = {
  ref: string;
  quote: string;
  /** checked: the quote is in the stored result. cited: the result exists but
   *  the quote isn't in it. missing: no such result, or it was an error. */
  status: "checked" | "cited" | "missing";
};

export type Finding = {
  claim: string;
  weight: "supports" | "contradicts" | "context";
  citations: Citation[];
  /** Best status across the citations. */
  status: "checked" | "cited" | "unsupported";
};

export type ActionKind = "contain_host" | "resolve_detections";

export type Report = {
  headline: string;
  summary: string;
  verdict: Verdict;
  confidence: Confidence;
  findings: Finding[];
  /** Things the agent saw and couldn't explain. They never count as support. */
  openLeads?: Finding[];
  wouldChange: string[];
  /** Labels of the detections this verdict covers. */
  covers: string[];
  actions: Array<{ kind: ActionKind; why: string }>;
  /** What the agent says a person still has to do. Only ever shown. */
  followUps?: string[];
  /** What the agent proposed, when the evidence check lowered it. */
  downgradedFrom?: Verdict;
  downgradeReason?: string;
  /** The agent's own headline, kept apart once its verdict was lowered. */
  claimedHeadline?: string;
};

export type EvidenceItem = {
  ref: string;
  tool: string;
  input: unknown;
  output: string;
  isError: boolean;
  durationMs: number;
  at: number;
};

export type PlanStep = {
  id: string;
  kind: ActionKind;
  tool: "falcon_contain_hosts" | "falcon_update_detections";
  args: Record<string, unknown>;
  title: string;
  target: string;
  why: string;
  impact: string;
  undo: string;
  check: string;
  warning?: string;
  /** One detection for each different activity the operator added by hand. */
  decided?: Array<Omit<SubjectDetection, "label">>;
};

export type StepResult = {
  stepId: string;
  /** confirmed: re-read from Falcon after the write. sent: accepted, not yet
   *  visible. unknown: the call failed in a way that may still have landed. */
  status: "confirmed" | "sent" | "already_done" | "failed" | "unknown" | "not_run";
  detail: string;
  at: number;
};

export type PlanStatus = "proposed" | "executing" | "done" | "failed" | "superseded" | "interrupted";

export type PlanView = {
  id: string;
  hash: string;
  status: PlanStatus;
  steps: PlanStep[];
  approvedStepIds: string[] | null;
  results: StepResult[];
  createdAt: number;
  approvedAt: number | null;
  expiresAt: number;
};

export type Precedent = {
  /** What matched: the exact command line, or the same file with the same technique. */
  basis: "command" | "file_technique";
  total: number;
  truePositive: number;
  falsePositive: number;
  inconclusive: number;
  latestId: string;
  latestTitle: string;
};

export type InvestigationStatus = "running" | "ready" | "failed" | "stopped";

export type InvestigationSummary = {
  id: string;
  subjectKey: string;
  kind: Subject["kind"];
  title: string;
  status: InvestigationStatus;
  phase: string;
  headline: string | null;
  /** The report's own advice on what a person still has to do. */
  followUps: string[];
  verdict: Verdict | null;
  confidence: Confidence | null;
  severity: number;
  detectionCount: number;
  decision: Verdict | null;
  decidedAt: number | null;
  planStatus: PlanStatus | null;
  /** Why the plan didn't land, when it failed. */
  planProblem: string | null;
  /** The verdict Falcon accepted for this, once it has. */
  recorded: QuickVerdict | null;
  /** Decided by the operator without a run, so there is no report. */
  manual: boolean;
  /** For one of those: the last investigation here that has a report. */
  reportId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type InvestigationEvent = {
  id: number;
  at: number;
  kind: string;
  detail: Record<string, unknown>;
};

export type InvestigationDetail = InvestigationSummary & {
  subject: Subject;
  host: HostFacts | null;
  report: Report | null;
  error: string | null;
  decisionNote: string | null;
  evidence: EvidenceItem[];
  plan: PlanView | null;
  events: InvestigationEvent[];
  precedents: Precedent[];
};

export type TrackRecord = {
  decided: number;
  agreed: number;
  /** Proposed false positive, operator decided true positive. */
  missedThreats: number;
};

/** Another host or person tied to a subject by the same file, command or user. */
export type RelatedCampaign = {
  basis: "file" | "command" | "user";
  label: string;
  /** The program behind it, and whether it comes with Windows. */
  file?: string;
  builtIn?: boolean;
  others: Array<{ hostname: string; aid?: string }>;
  detectionCount: number;
  /** Chat instruction that traces it across every host. */
  primer: string;
  /** Opens the spread map. */
  spread?: SpreadAnchor;
};

export type InboxItem = {
  subject: Subject;
  /** The largest campaign this host is part of. */
  related?: RelatedCampaign;
  investigation: InvestigationSummary | null;
  /** Open detections that arrived after the latest investigation started. */
  newSince: number;
  /** Older ones are open too that nobody has decided, past what it covered. */
  leftover: boolean;
  /** False once none of its detections are open in Falcon. */
  open: boolean;
  /** Put off by the operator until this time (ms). */
  snoozedUntil: number | null;
};

/** Open detections that are one activity, for showing before confirming. */
export type MatchGroup = {
  /** Matches something already decided. Otherwise the operator has to add it. */
  same: boolean;
  names: string[];
  severity: number;
  /** These tell apart groups whose names and commands look alike. */
  user?: string;
  file?: string;
  sha256?: string;
  items: Array<{ command: string; at?: string }>;
};

export type MatchPreview = {
  ok: true;
  verdict: QuickVerdict;
  /** Null when there is nothing to offer. */
  hash: string | null;
  impact: string;
  undo: string;
  groups: MatchGroup[];
  /** Undecided detections on the host that aren't offered and stay as they are. */
  left: number;
  /** Only the newest open detections were looked at, or only some can go at once. */
  partial: boolean;
};

/** What a choice on a host's timeline would change, by activity. */
export type ChoicePreview = {
  ok: true;
  /** Null when nothing chosen can get this verdict. */
  hash: string | null;
  verdict: QuickVerdict;
  impact: string;
  undo: string;
  groups: MatchGroup[];
  /** Chosen, but can't be closed from here. */
  left: number;
  /** More was chosen than one approval covers. */
  partial: boolean;
};

/** Exactly what a verdict from Today would change, and the hash that approves it. */
export type VerdictPreview = {
  ok: true;
  hash: string;
  title: string;
  impact: string;
  undo: string;
  /** Open detections past the per-row cap, which this leaves alone. */
  omitted: number;
};
