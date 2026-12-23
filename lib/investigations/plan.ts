import { createHash } from "node:crypto";
import type { FoundGroup } from "./matching";
import type { ActionKind, HostFacts, PlanStep, QuickVerdict, StepResult, Subject, Verdict } from "./types";

// Plans: what an investigation may change, and how an approved plan runs.
//
// The agent only says WHICH kind of action it recommends and why. Every target
// and argument is filled in here from data Eyas read itself, so a prompt
// injection in a command line can't aim a write somewhere else. The operator
// approves the exact steps (by hash), and executePlan runs those steps with no
// model involved. Pure apart from the injected calls
// (scripts/test-investigations.mjs).

export const PLAN_TTL_MS = 24 * 60 * 60 * 1000;
const AID = /^[0-9a-f]{32}$/;

/** The only writes a plan can hold. Releasing containment, group changes and
 *  deletes stay in chat, where their extra guards live. */
export const PLAN_TOOLS: Readonly<Record<ActionKind, PlanStep["tool"]>> = {
  contain_host: "falcon_contain_hosts",
  resolve_detections: "falcon_update_detections",
};

const CONTAINED = new Set(["contained", "containment_pending"]);

export function compilePlan(input: {
  /** Null for a verdict given straight from Today, without an investigation. */
  investigationId: string | null;
  subject: Subject;
  host: HostFacts | null;
  verdict: Verdict;
  covers: string[];
  actions: Array<{ kind: ActionKind; why: string }>;
}): PlanStep[] {
  const { subject, host, verdict } = input;
  if (verdict === "inconclusive") return [];
  const steps: PlanStep[] = [];
  const why = (kind: ActionKind) => input.actions.find((a) => a.kind === kind)?.why;

  const containWhy = why("contain_host");
  if (
    verdict === "true_positive" &&
    containWhy &&
    subject.kind === "host" &&
    subject.aid &&
    AID.test(subject.aid) &&
    !subject.contained &&
    !CONTAINED.has(host?.status ?? "")
  ) {
    const role = host?.role ?? "";
    const isDc = /domain controller/i.test(role);
    steps.push({
      id: "contain",
      kind: "contain_host",
      tool: PLAN_TOOLS.contain_host,
      args: { ids: [subject.aid] },
      title: `Contain ${subject.title}`,
      target: subject.title,
      why: containWhy,
      impact:
        "The host loses all network access except to Falcon and any allowlisted addresses. Its users and services are cut off until containment is lifted.",
      undo: "Lift containment from chat or the Falcon console.",
      check: "Reads the host's containment status back from Falcon.",
      warning: isDc
        ? "This is a domain controller. Containing it can stop sign-ins across the domain."
        : /server/i.test(role)
          ? "This is a server. Anything that depends on it will lose access."
          : undefined,
    });
  }

  // One that already carries a verdict in Falcon isn't decided twice.
  const covered = subject.detections.filter((d) => input.covers.includes(d.label) && !d.recorded);
  const resolveWhy = why("resolve_detections");
  if (covered.length > 0 && resolveWhy) {
    steps.push(
      resolveStep({
        id: "resolve",
        verdict,
        ids: covered.map((d) => d.id),
        target: covered.map((d) => d.label).join(", "),
        why: resolveWhy,
        by: input.investigationId ? `approved by the operator in Eyas investigation ${input.investigationId}` : "decided by the operator in Eyas",
      }),
    );
  }
  return steps;
}

function resolveStep(s: { id: string; verdict: QuickVerdict; ids: string[]; target: string; why: string; by: string; more?: boolean }): PlanStep {
  const n = s.ids.length;
  const noun = `${s.more ? "more " : ""}${n === 1 ? "detection" : "detections"}`;
  const fp = s.verdict === "false_positive";
  return {
    id: s.id,
    kind: "resolve_detections",
    tool: PLAN_TOOLS.resolve_detections,
    // A confirmed threat is tagged and kept open: closing it belongs to the
    // response workflow, once the host is clean.
    args: {
      ids: s.ids,
      status: fp ? "closed" : "in_progress",
      add_tags: [s.verdict],
      append_comment: `${fp ? "False positive" : "True positive"}, ${s.by}.`,
    },
    title: fp ? `Close ${n} ${noun} as false positive` : `Mark ${n} ${noun} true positive`,
    target: s.target,
    why: s.why,
    impact: fp
      ? "Leaves the open queue and counts as a false positive in Falcon."
      : "Stays open as in progress, tagged as a confirmed threat.",
    undo: fp ? "Reopen in Falcon and remove the tag." : "Remove the tag in Falcon.",
    check: "Reads each detection's status and tag back from Falcon.",
  };
}

/** The step id of a plan that carries a verdict over to more detections.
 *  It sits beside the investigation's own plan and never replaces it. */
export const MATCHING_STEP = "matching";

export function compileMatching(investigationId: string, host: string, verdict: QuickVerdict, groups: FoundGroup[]): PlanStep[] {
  const ids = groups.flatMap((g) => g.items.map((d) => d.id));
  // Different activity can only be marked a threat, never closed from here.
  const added = groups.filter((g) => !g.same);
  if (ids.length === 0 || (added.length > 0 && verdict !== "true_positive")) return [];
  return [
    {
      ...resolveStep({
        id: MATCHING_STEP,
        verdict,
        ids,
        more: true,
        target: host,
        why: added.length ? "Chosen by you from this host's open detections." : "The same activity as detections you already decided.",
        by: `approved by the operator in Eyas investigation ${investigationId}`,
      }),
      // So their repeats match next time.
      ...(added.length > 0 && { decided: added.map((g) => g.first) }),
    },
  ];
}

/** One step for detections the operator chose on a host's timeline. It is the
 *  verdict's own plan. `decided` keeps one of each activity, so their repeats
 *  are recognised later. */
export function compileChosen(host: string, verdict: QuickVerdict, groups: FoundGroup[]): PlanStep[] {
  const ids = groups.flatMap((g) => g.items.map((d) => d.id));
  if (ids.length === 0) return [];
  return [
    {
      ...resolveStep({ id: "resolve", verdict, ids, target: host, why: "Chosen by you on this host's timeline.", by: "decided by the operator in Eyas" }),
      decided: groups.map((g) => g.first),
    },
  ];
}

export function planHash(investigationId: string, envId: string, steps: PlanStep[]): string {
  return createHash("sha256").update(JSON.stringify([investigationId, envId, steps])).digest("hex");
}

type Obj = Record<string, unknown>;

export type PlanDeps = {
  /** True when the agent-visible catalog has this tool and it is on the
   *  approval-gated list. Tools Eyas hides must not run from a plan either. */
  isRunnable: (tool: string) => boolean;
  call: (tool: string, args: Obj) => Promise<{ obj: Obj | null; error: string | null }>;
  readHost: (aid: string) => Promise<Obj | null>;
  readDetections: (ids: string[]) => Promise<Obj[] | null>;
  /** Throws when the tenant this plan was approved for is no longer active. */
  assertTenant: () => void;
  onResult?: (r: StepResult) => void;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function resolvedAs(row: Obj, status: string, tag: string): boolean {
  return row.status === status && strings(row.tags).includes(tag);
}

/** Run approved steps in order and stop at the first one that doesn't land. */
export async function executePlan(steps: PlanStep[], deps: PlanDeps): Promise<StepResult[]> {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const results: StepResult[] = [];
  let stopped = false;
  for (const step of steps) {
    let r: Omit<StepResult, "stepId" | "at">;
    if (stopped) {
      r = { status: "not_run", detail: "An earlier step didn't complete." };
    } else {
      try {
        deps.assertTenant();
        r =
          PLAN_TOOLS[step.kind] !== step.tool || !deps.isRunnable(step.tool)
            ? { status: "failed", detail: "This action isn't available here. Nothing was changed." }
            : step.kind === "contain_host"
              ? await contain(step, deps, wait)
              : await resolve(step, deps, wait);
      } catch (e) {
        r = { status: "failed", detail: e instanceof Error ? e.message : String(e) };
      }
      stopped = r.status === "failed" || r.status === "unknown";
    }
    const full: StepResult = { stepId: step.id, at: now(), ...r };
    results.push(full);
    deps.onResult?.(full);
  }
  return results;
}

type Outcome = Omit<StepResult, "stepId" | "at">;
const MAYBE = "It may still have taken effect, so check Falcon before trying again.";

/** Falcon can report a failure inside a normal result. */
function refusal(r: { obj: Obj | null; error: string | null }): string | null {
  if (r.error) return r.error;
  if (r.obj?.error) return typeof r.obj.error === "string" ? r.obj.error : "Falcon returned an error.";
  if (r.obj?.partial_success || r.obj?.partial_failure) return "Falcon only completed part of this.";
  return null;
}

async function contain(step: PlanStep, deps: PlanDeps, wait: (ms: number) => Promise<void>): Promise<Outcome> {
  const aid = strings(step.args.ids)[0];
  const before = await deps.readHost(aid);
  if (!before) return { status: "failed", detail: "Couldn't read the host's current state, so nothing was changed." };
  if (CONTAINED.has(String(before.status))) return { status: "already_done", detail: "The host was already contained." };
  const res = await deps.call(step.tool, step.args);
  const error = refusal(res);
  if (error) return { status: "unknown", detail: `${error} ${MAYBE}` };
  if (!strings(res.obj?.succeeded_ids).some((x) => x.toLowerCase() === aid)) {
    return { status: "unknown", detail: `Falcon didn't confirm the request. ${MAYBE}` };
  }
  for (let i = 0; i < 3; i++) {
    await wait(2000);
    const status = String((await deps.readHost(aid))?.status ?? "");
    if (status === "contained") return { status: "confirmed", detail: "Falcon reports the host as contained." };
    if (status === "containment_pending") {
      return { status: "sent", detail: "Falcon accepted it. The sensor hasn't confirmed containment yet." };
    }
  }
  return { status: "sent", detail: "Falcon accepted it, but the host status hasn't changed yet." };
}

async function resolve(step: PlanStep, deps: PlanDeps, wait: (ms: number) => Promise<void>): Promise<Outcome> {
  const ids = strings(step.args.ids);
  const status = String(step.args.status);
  const tag = strings(step.args.add_tags)[0];
  const before = await deps.readDetections(ids);
  if (!before || before.length < ids.length) {
    return { status: "failed", detail: "Couldn't read every detection's current state, so nothing was changed." };
  }
  if (before.every((d) => resolvedAs(d, status, tag))) {
    return { status: "already_done", detail: "They were already resolved this way." };
  }
  // Someone else decided in the meantime. Don't overwrite it.
  const moved = before.filter(
    (d) => d.status === "closed" || strings(d.tags).some((t) => (t === "true_positive" || t === "false_positive") && t !== tag),
  );
  if (moved.length > 0) {
    return {
      status: "failed",
      detail: `${moved.length} of ${ids.length} were already closed or decided differently in Falcon. Nothing was changed.`,
    };
  }
  const error = refusal(await deps.call(step.tool, step.args));
  if (error) return { status: "unknown", detail: `${error} ${MAYBE}` };
  for (let i = 0; i < 3; i++) {
    await wait(1500);
    const after = await deps.readDetections(ids);
    if (after && after.length >= ids.length && after.every((d) => resolvedAs(d, status, tag))) {
      return { status: "confirmed", detail: `Falcon shows all ${ids.length} updated.` };
    }
  }
  return { status: "sent", detail: "Falcon accepted it, but the change isn't visible yet." };
}
