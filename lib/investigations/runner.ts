import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { maybeFenceToolResult } from "@/lib/chat/agent-loop";
import { beginInFlight, endInFlight } from "@/lib/chat/in-flight";
import { runSubAgent } from "@/lib/chat/sub-agent";
import { getActiveEnvironmentId } from "@/lib/config/environments";
import { logUsage } from "@/lib/cost/log";
import { fetchContainedAids } from "@/lib/hosts/contained";
import { getAnthropicClient, getAnthropicModel } from "@/lib/llm/anthropic";
import { createMessage } from "@/lib/llm/messages";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { buildToolBridge, makeCallNative, makeEyasToolContext } from "@/lib/mcp/tool-bridge";
import { walkHostAlerts } from "@/lib/eyas-tools/ir/alerts";
import { requiresApproval } from "@/lib/mcp/write-tools";
import { clusterCampaigns, type Campaign } from "@/lib/queue/campaigns";
import { fetchOpenEndpointDetections, fetchOpenIdpDetections } from "@/lib/queue/fetch-open";
import { rankDetections } from "@/lib/queue/rank";
import { findMatches, pickGroups, showGroup, takeMatches, type FoundGroup } from "./matching";
import { compileMatching, compilePlan, executePlan, planHash } from "./plan";
import { FINAL_NUDGE, INVESTIGATION_SYSTEM, INVESTIGATION_TOOLS, investigationPrompt, repairPrompt } from "./prompt";
import { describeRunError, groundReport, parseReport } from "./report";
import { clearSnooze, setSnooze } from "./snooze";
import * as store from "./store";
import { groupSubjects, toDetection } from "./subjects";
import type { EvidenceItem, HostFacts, MatchPreview, PlanStep, QuickVerdict, Subject, VerdictPreview } from "./types";

// Runs investigations and approved plans in the background, so closing the tab
// doesn't lose one. The page polls the database for progress. Nothing here
// starts by itself: every run and every plan begins with an operator's click.

export const MAX_CONCURRENT = 3;
const MAX_ITERATIONS = 12;
const SUBJECT_TTL_MS = 5 * 60 * 1000;
/** Long enough to read through a busy host's list. Each detection's state is
 *  read again right before the update. */
const MATCH_TTL_MS = 30 * 60 * 1000;
/** How many open detections are compared, and how many one approval can cover. */
const MATCH_SCAN = 1000;
const MATCH_LIMIT = 500;

// globalThis-pinned: Next.js gives each route its own copy of this module.
const g = globalThis as unknown as {
  __eyasInvestigations?: {
    live: Map<string, AbortController>;
    subjects: { envId: string; at: number; list: Subject[] } | null;
    /** Match previews on screen, by hash. */
    matches: Map<string, { envId: string; id: string; at: number; verdict: QuickVerdict; groups: FoundGroup[] }>;
  };
};
const state: NonNullable<typeof g.__eyasInvestigations> = (g.__eyasInvestigations ??= { live: new Map(), subjects: null, matches: new Map() });

const isLive = (id: string) => state.live.has(id);
const liveRuns = () => [...state.live.keys()].filter((k) => k.startsWith("inv_")).length;

/** Call before reading investigations: settles any a restart cut off. */
export function settleInterrupted(): void {
  store.markInterrupted(isLive);
}

export type OpenWork = {
  subjects: Subject[];
  campaigns: Campaign[];
  contained: number;
  /** Every open detection, listed or not. */
  open: number;
  /** Open detections on hosts that aren't among the subjects. */
  elsewhere: number;
};

export async function loadSubjects(): Promise<Subject[]> {
  return (await loadOpenWork()).subjects;
}

/** Everything Today shows, from one set of Falcon reads: the ranked subjects,
 *  the campaigns that link them, and how many hosts are contained. */
export async function loadOpenWork(): Promise<OpenWork> {
  const envId = getActiveEnvironmentId();
  // Hosts decided before are asked about by name: a busy host elsewhere could
  // push their new detections out of the list.
  const decidedHosts = store.latestBySubject(envId).flatMap((s) => (s.subject.aid ? [s.subject.aid] : []));
  const work = await withFalconMcpClient(async (client) => {
    const [endpoint, identity, contained] = await Promise.all([
      fetchOpenEndpointDetections(client, decidedHosts),
      fetchOpenIdpDetections(client),
      fetchContainedAids(),
    ]);
    const rows = [...endpoint.rows.map((d) => ({ ...d, source: "epp" as const })), ...identity];
    return {
      subjects: groupSubjects(rankDetections(rows, contained, Date.now(), endpoint.hosts), endpoint.hosts),
      campaigns: clusterCampaigns(rows, contained),
      contained: contained.size,
      open: endpoint.total + identity.length,
      elsewhere: endpoint.elsewhere,
    };
  });
  // The tenant can be switched while this loads. Don't file one tenant's
  // detections under another.
  if (getActiveEnvironmentId() !== envId) throw new Error("The active environment changed while loading. Refresh.");
  state.subjects = { envId, at: Date.now(), list: work.subjects };
  return work;
}

type Refused = { ok: false; status: number; error: string };
export type StartResult = { ok: true; id: string } | Refused;

const GONE: Refused = { ok: false, status: 404, error: "It no longer has open detections." };
const SWITCHED: Refused = { ok: false, status: 409, error: "The active environment changed. Refresh." };

/** The subject as Today last showed it, or freshly read when that is old. */
async function currentSubject(envId: string, subjectKey: string): Promise<Subject | undefined> {
  const cached = state.subjects;
  const fresh = cached && cached.envId === envId && Date.now() - cached.at < SUBJECT_TTL_MS ? cached.list : null;
  return (fresh ?? (await loadSubjects())).find((s) => s.key === subjectKey);
}

export async function startInvestigation(subjectKey: string): Promise<StartResult> {
  settleInterrupted();
  const envId = getActiveEnvironmentId();
  const already = store.runningFor(envId, subjectKey);
  if (already) return { ok: true, id: already };

  const subject = await currentSubject(envId, subjectKey);

  // Everything from here to the lock is synchronous, so two clicks can't both
  // start a run and the tenant can't change in between.
  if (getActiveEnvironmentId() !== envId) return SWITCHED;
  if (!subject) return GONE;
  const raced = store.runningFor(envId, subjectKey);
  if (raced) return { ok: true, id: raced };
  if (liveRuns() >= MAX_CONCURRENT) {
    return { ok: false, status: 429, error: `${MAX_CONCURRENT} investigations are already running. Wait for one to finish.` };
  }
  const id = store.createInvestigation(envId, subject);
  const abort = new AbortController();
  state.live.set(id, abort);
  beginInFlight();
  void run(id, envId, subject, abort.signal)
    .catch((e: unknown) => {
      if (abort.signal.aborted) store.endWithoutReport(id, "stopped", null);
      else store.endWithoutReport(id, "failed", describeRunError(e));
    })
    .finally(() => {
      state.live.delete(id);
      endInFlight();
    });
  return { ok: true, id };
}

/** A verdict only ever tags or closes detections. Isolating a host needs an
 *  investigation or the response workflow. */
function verdictSteps(subject: Subject, verdict: QuickVerdict): PlanStep[] {
  return compilePlan({
    investigationId: null,
    subject,
    host: null,
    verdict,
    covers: subject.detections.map((d) => d.label),
    actions: [{ kind: "resolve_detections", why: "Records the verdict you chose." }],
  });
}

export async function previewVerdict(subjectKey: string, verdict: QuickVerdict): Promise<VerdictPreview | Refused> {
  const envId = getActiveEnvironmentId();
  const subject = await currentSubject(envId, subjectKey);
  const steps = subject ? verdictSteps(subject, verdict) : [];
  if (!subject) return GONE;
  if (steps.length === 0) return { ok: false, status: 409, error: "These already have a verdict in Falcon." };
  const [step] = steps;
  return { ok: true, hash: planHash("", envId, steps), title: step.title, impact: step.impact, undo: step.undo, omitted: subject.omitted };
}

/** The operator confirmed a verdict. `hash` covers every detection id, so this
 *  runs only if the change is still the one that was on screen. */
export async function applyVerdict(subjectKey: string, verdict: QuickVerdict, hash: string): Promise<StartResult> {
  settleInterrupted();
  const envId = getActiveEnvironmentId();
  const subject = await currentSubject(envId, subjectKey);
  // Synchronous from here, so two clicks can't both get through.
  if (getActiveEnvironmentId() !== envId) return SWITCHED;
  if (!subject) return GONE;
  if (store.runningFor(envId, subjectKey) || store.isApplying(envId, subjectKey)) {
    return { ok: false, status: 409, error: "Something is already running for this. Wait for it to finish." };
  }
  const steps = verdictSteps(subject, verdict);
  if (planHash("", envId, steps) !== hash) {
    return { ok: false, status: 409, error: "The detections changed while you were deciding. Check it again." };
  }
  // Keep only what this decides: the settled ones belong to earlier verdicts.
  const decided = { ...subject, detections: subject.detections.filter((d) => !d.recorded) };
  const made = store.createDecision(envId, decided, verdict, steps);
  if (!made || !startPlan(envId, made.id, made.planId, made.hash, steps.map((s) => s.id))) {
    return { ok: false, status: 409, error: "The verdict couldn't start. Try again." };
  }
  clearSnooze(envId, subjectKey);
  return { ok: true, id: made.id };
}

const NO_VERDICT: Refused = { ok: false, status: 409, error: "Record a verdict in Falcon first." };

/** The host's other open detections by activity: the ones that match a
 *  decision, and different ones the operator can add. The list is kept here under its hash: a busy host gets
 *  new detections all the time, and approving must run what was on screen. */
export async function previewMatching(id: string): Promise<MatchPreview | Refused> {
  const envId = getActiveEnvironmentId();
  const inv = store.getInvestigation(envId, id);
  const { recorded: verdict, subject } = inv ?? {};
  if (!inv || !subject) return { ok: false, status: 404, error: "Investigation not found." };
  const aid = subject.aid;
  if (!verdict || subject.kind !== "host" || !aid || !/^[0-9a-f]{32}$/.test(aid)) return NO_VERDICT;

  const walk = await withFalconMcpClient((client) =>
    walkHostAlerts(makeEyasToolContext(client), aid, { openOnly: true, cap: MATCH_SCAN }),
  );
  if (getActiveEnvironmentId() !== envId) return SWITCHED;
  if (!walk.ok) return { ok: false, status: 502, error: String(walk.payload.error ?? "Falcon didn't return this host's detections.") };
  const seen = new Set<string>();
  const open = walk.alerts.flatMap((a) => {
    const cid = str(a.composite_id);
    if (!cid || seen.has(cid)) return [];
    seen.add(cid);
    const d = toDetection(a, cid);
    return d.recorded ? [] : [d];
  });
  const found = findMatches(verdict, store.decidedOn(envId, inv.subjectKey), open);
  const groups = takeMatches(found.groups, MATCH_LIMIT);
  const total = (list: FoundGroup[]) => list.reduce((n, x) => n + x.items.length, 0);
  // Every group on the list, only to hash it and describe what it would do.
  const steps = compileMatching(id, subject.title, verdict, groups);
  const now = Date.now();
  for (const [h, m] of state.matches) if (now - m.at > MATCH_TTL_MS) state.matches.delete(h);
  const hash = steps.length ? planHash(id, envId, steps) : null;
  if (hash) state.matches.set(hash, { envId, id, at: now, verdict, groups });
  return {
    ok: true,
    verdict,
    hash,
    impact: steps[0]?.impact ?? "",
    undo: steps[0]?.undo ?? "",
    groups: groups.map(showGroup),
    left: found.left,
    partial: walk.truncated || total(found.groups) > total(groups),
  };
}

/** The operator confirmed these groups of a match preview, by position.
 *  Synchronous, so it runs once. */
export function applyMatching(id: string, hash: string, picks: unknown): StartResult {
  settleInterrupted();
  const envId = getActiveEnvironmentId();
  const shown = state.matches.get(hash);
  if (!shown || shown.id !== id || shown.envId !== envId || Date.now() - shown.at > MATCH_TTL_MS) {
    return { ok: false, status: 409, error: "This list is out of date. Check again." };
  }
  const inv = store.getInvestigation(envId, id);
  if (!inv?.recorded || inv.recorded !== shown.verdict) return NO_VERDICT;
  const chosen = pickGroups(shown.groups, picks);
  const steps = chosen ? compileMatching(id, inv.title, shown.verdict, chosen) : [];
  if (steps.length === 0) return { ok: false, status: 400, error: "Choose at least one group from the list." };
  if (store.runningFor(envId, inv.subjectKey) || store.isApplying(envId, inv.subjectKey)) {
    return { ok: false, status: 409, error: "Something is already running for this. Wait for it to finish." };
  }
  state.matches.delete(hash);
  const plan = store.createMatching(id, envId, steps);
  if (!plan || !startPlan(envId, id, plan.planId, plan.hash, steps.map((s) => s.id))) {
    return { ok: false, status: 409, error: "It couldn't start. Check again." };
  }
  return { ok: true, id };
}

export async function snoozeSubject(subjectKey: string, until: number | null): Promise<{ ok: true } | Refused> {
  const envId = getActiveEnvironmentId();
  if (until === null) {
    clearSnooze(envId, subjectKey);
    return { ok: true };
  }
  const subject = await currentSubject(envId, subjectKey);
  if (getActiveEnvironmentId() !== envId) return SWITCHED;
  if (!subject) return GONE;
  setSnooze(envId, subjectKey, until, subject.newestAt);
  return { ok: true };
}

export function stopInvestigation(id: string): boolean {
  const c = state.live.get(id);
  if (!c) return false;
  store.setPhase(id, "Stopping");
  c.abort();
  return true;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

async function readHostFacts(client: Client, aid: string): Promise<HostFacts | null> {
  const r = await makeEyasToolContext(client).searchNative("falcon_search_hosts", {
    filter: `device_id:'${aid}'`,
    limit: 1,
  });
  const h = "items" in r ? r.items?.[0] : undefined;
  if (!h) return null;
  return {
    status: str(h.status),
    role: str(h.product_type_desc),
    lastSeen: str(h.last_seen),
    rtrState: str(h.rtr_state),
    os: str(h.os_product_name) ?? str(h.os_version),
  };
}

async function run(id: string, envId: string, subject: Subject, signal: AbortSignal): Promise<void> {
  const evidence: EvidenceItem[] = [];
  const record = (e: Omit<EvidenceItem, "ref" | "at">): string => {
    const item: EvidenceItem = { ref: `E${evidence.length + 1}`, at: Date.now(), ...e };
    evidence.push(item);
    store.addEvidence(id, item);
    return item.ref;
  };

  await withFalconMcpClient(async (client) => {
    store.setPhase(id, "Reading the host");
    const host = subject.aid ? await readHostFacts(client, subject.aid) : null;
    if (host) store.setHost(id, host);
    if (signal.aborted) throw new Error("stopped");

    // E1 is always the detections and host facts, stored exactly as the agent
    // sees them. The composite ids stay out: the agent works with labels, and
    // Eyas maps them back.
    const shown = subject.detections.map((d) => ({ ...d, id: undefined, recorded: undefined }));
    const e1 = JSON.stringify({ entity: subject.title, contained: subject.contained, host, detections: shown }, null, 1);
    record({ tool: "open_detections", input: {}, output: e1, isError: false, durationMs: 0 });

    store.setPhase(id, "Gathering evidence");
    const result = await runSubAgent({
      mcp: client,
      systemPrompt: INVESTIGATION_SYSTEM,
      userPrompt: investigationPrompt(
        subject,
        store.findPrecedents(envId, subject, id),
        `[Evidence E1]\n${maybeFenceToolResult("open_detections", e1)}`,
      ),
      toolFilter: (n) => INVESTIGATION_TOOLS.has(n),
      maxIterations: MAX_ITERATIONS,
      surface: "investigation",
      signal,
      finalNudge: FINAL_NUDGE,
      onToolCall: (c) => {
        const ref = record({ tool: c.name, input: c.input, output: c.output, isError: c.is_error, durationMs: c.duration_ms });
        return `[Evidence ${ref}]`;
      },
    });
    if (signal.aborted) throw new Error("stopped");

    store.setPhase(id, "Checking the evidence");
    let parsed = parseReport(result.text, subject);
    if (!parsed.ok && result.text.trim()) {
      parsed = parseReport(await repair(result.text, parsed.error, signal), subject);
    }
    if (signal.aborted) throw new Error("stopped");
    if (!parsed.ok) throw new Error(`The agent didn't return a usable report. ${parsed.error}`);

    const report = groundReport(parsed.report, evidence);
    const steps = compilePlan({
      investigationId: id,
      subject,
      host,
      verdict: report.verdict,
      covers: report.covers,
      actions: report.actions,
    });
    store.finishWithReport(id, envId, report, steps);
  });
}

async function repair(raw: string, error: string, signal: AbortSignal): Promise<string> {
  const m = await createMessage(
    getAnthropicClient(),
    {
      model: getAnthropicModel(),
      max_tokens: 4096,
      system: INVESTIGATION_SYSTEM,
      messages: [{ role: "user", content: repairPrompt(raw, error) }],
    },
    { signal },
  );
  void logUsage({
    ts: new Date().toISOString(),
    model: getAnthropicModel(),
    surface: "investigation",
    iterations: 1,
    usage: {
      input_tokens: m.usage.input_tokens ?? 0,
      output_tokens: m.usage.output_tokens ?? 0,
      cache_creation_input_tokens: m.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: m.usage.cache_read_input_tokens ?? 0,
    },
  });
  return m.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

/** Start a plan the operator just approved. The claim is atomic and works
 *  once; execution then follows the stored steps with no model involved. */
export function startPlan(envId: string, id: string, planId: string, hash: string, stepIds: string[]): boolean {
  settleInterrupted();
  if (getActiveEnvironmentId() !== envId) return false;
  const steps = store.claimPlan(id, planId, hash, stepIds);
  if (!steps) return false;
  state.live.set(planId, new AbortController());
  beginInFlight();
  void runPlan(envId, id, planId, steps)
    .catch((e: unknown) => {
      store.addEvent(id, "plan_error", { error: e instanceof Error ? e.message : String(e) });
      store.finishPlan(planId, "failed");
    })
    .finally(() => {
      state.live.delete(planId);
      endInFlight();
    });
  return true;
}

async function runPlan(envId: string, id: string, planId: string, steps: PlanStep[]): Promise<void> {
  await withFalconMcpClient(async (client) => {
    const visible = new Set((await buildToolBridge(client)).anthropicTools.map((t) => t.name));
    const ctx = makeEyasToolContext(client);
    const results = await executePlan(steps, {
      isRunnable: (t) => visible.has(t) && requiresApproval(t),
      call: makeCallNative(client),
      readHost: async (aid) => {
        const r = await ctx.searchNative("falcon_search_hosts", { filter: `device_id:'${aid}'`, limit: 1 });
        return ("items" in r ? r.items?.[0] : undefined) ?? null;
      },
      readDetections: async (ids) => {
        const r = await ctx.searchNative("falcon_get_detection_details", { ids });
        return "items" in r && !("scope_pending" in r && r.scope_pending) ? (r.items ?? null) : null;
      },
      assertTenant: () => {
        if (getActiveEnvironmentId() !== envId) throw new Error("The active environment changed. Nothing was run.");
      },
      onResult: (r) => store.recordStep(id, planId, r),
    });
    store.finishPlan(planId, results.some((r) => r.status === "failed" || r.status === "unknown") ? "failed" : "done");
  });
}
