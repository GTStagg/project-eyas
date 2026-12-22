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
import { requiresApproval } from "@/lib/mcp/write-tools";
import { clusterCampaigns, type Campaign } from "@/lib/queue/campaigns";
import { WINDOW_DAYS, fetchOpenEndpointDetections, fetchOpenIdpDetections } from "@/lib/queue/fetch-open";
import { rankDetections } from "@/lib/queue/rank";
import { compilePlan, executePlan } from "./plan";
import { FINAL_NUDGE, INVESTIGATION_SYSTEM, INVESTIGATION_TOOLS, investigationPrompt, repairPrompt } from "./prompt";
import { describeRunError, groundReport, parseReport } from "./report";
import * as store from "./store";
import { groupSubjects } from "./subjects";
import type { EvidenceItem, HostFacts, PlanStep, Subject } from "./types";

// Runs investigations and approved plans in the background, so closing the tab
// doesn't lose one. The page polls the database for progress. Nothing here
// starts by itself: every run and every plan begins with an operator's click.

export const MAX_CONCURRENT = 3;
const MAX_ITERATIONS = 12;
const SUBJECT_TTL_MS = 5 * 60 * 1000;

// globalThis-pinned: Next.js gives each route its own copy of this module.
const g = globalThis as unknown as {
  __eyasInvestigations?: {
    live: Map<string, AbortController>;
    subjects: { envId: string; at: number; list: Subject[] } | null;
  };
};
const state = (g.__eyasInvestigations ??= { live: new Map(), subjects: null });

const isLive = (id: string) => state.live.has(id);
const liveRuns = () => [...state.live.keys()].filter((k) => k.startsWith("inv_")).length;

/** Call before reading investigations: settles any a restart cut off. */
export function settleInterrupted(): void {
  store.markInterrupted(isLive);
}

export type OpenWork = { subjects: Subject[]; campaigns: Campaign[]; contained: number };

export async function loadSubjects(): Promise<Subject[]> {
  return (await loadOpenWork()).subjects;
}

/** Everything Today shows, from one set of Falcon reads: the ranked subjects,
 *  the campaigns that link them, and how many hosts are contained. */
export async function loadOpenWork(): Promise<OpenWork> {
  const envId = getActiveEnvironmentId();
  const cutoff = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const work = await withFalconMcpClient(async (client) => {
    const [endpoint, identity, contained] = await Promise.all([
      fetchOpenEndpointDetections(client, cutoff),
      fetchOpenIdpDetections(client),
      fetchContainedAids(),
    ]);
    const rows = [...endpoint.map((d) => ({ ...d, source: "epp" as const })), ...identity];
    return {
      subjects: groupSubjects(rankDetections(rows, contained)),
      campaigns: clusterCampaigns(rows, contained),
      contained: contained.size,
    };
  });
  // The tenant can be switched while this loads. Don't file one tenant's
  // detections under another.
  if (getActiveEnvironmentId() !== envId) throw new Error("The active environment changed while loading. Refresh.");
  state.subjects = { envId, at: Date.now(), list: work.subjects };
  return work;
}

export type StartResult = { ok: true; id: string } | { ok: false; status: number; error: string };

export async function startInvestigation(subjectKey: string): Promise<StartResult> {
  settleInterrupted();
  const envId = getActiveEnvironmentId();
  const already = store.runningFor(envId, subjectKey);
  if (already) return { ok: true, id: already };

  const cached = state.subjects;
  const fresh = cached && cached.envId === envId && Date.now() - cached.at < SUBJECT_TTL_MS ? cached.list : null;
  const subject = (fresh ?? (await loadSubjects())).find((s) => s.key === subjectKey);

  // Everything from here to the lock is synchronous, so two clicks can't both
  // start a run and the tenant can't change in between.
  if (getActiveEnvironmentId() !== envId) return { ok: false, status: 409, error: "The active environment changed. Refresh." };
  if (!subject) return { ok: false, status: 404, error: "It no longer has open detections." };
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
    const shown = subject.detections.map((d) => ({ ...d, id: undefined }));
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
