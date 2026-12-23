import { notRecorded } from "./today";
import type { InboxItem, InvestigationDetail, Subject, SubjectDetection } from "./types";

// What is left for a person once a verdict is given. Eyas only isolates hosts
// and records verdicts, so the rest has to be said. Pure
// (scripts/test-investigations.mjs).

export type Todo = { text: string; /** Written by the agent, not worked out by Eyas. */ suggested?: boolean };

const DONE = new Set(["confirmed", "already_done", "sent"]);
type Covered = Pick<SubjectDetection, "tactic" | "user">;
const has = (list: Covered[], tactic: string) => list.some((d) => d.tactic?.toLowerCase() === tactic);
const s = (n: number) => (n === 1 ? "" : "s");

export function stillToDo(inv: Pick<InvestigationDetail, "subject" | "host" | "report" | "plan" | "decision" | "recorded" | "manual">): Todo[] {
  const { subject, host, report, plan } = inv;
  const verdict = inv.decision ?? report?.verdict;
  if (!verdict || verdict === "inconclusive") return [];
  const covered = inv.manual || !report ? subject.detections : subject.detections.filter((d) => report.covers.includes(d.label));
  const more: Todo[] =
    subject.omitted > 0
      ? [{ text: `Check the other detections here. ${subject.omitted.toLocaleString()} open one${s(subject.omitted)} ${subject.omitted === 1 ? "wasn't" : "weren't"} part of this verdict.` }]
      : [];
  if (verdict === "false_positive") {
    return [...more, { text: "If this keeps coming back, ask in chat for an exclusion that covers only this activity." }];
  }

  const step = plan?.steps.find((x) => x.kind === "contain_host");
  const pending = step && (plan!.status === "proposed" || (plan!.status === "executing" && plan!.approvedStepIds?.includes(step.id)));
  const isolated = subject.contained || host?.status === "contained" || plan?.results.some((r) => r.stepId === step?.id && DONE.has(r.status));
  const leads = report?.openLeads?.length ?? 0;
  return [
    ...respond(subject, covered, isolated ? "done" : pending ? "planned" : "open", report?.followUps),
    ...(leads ? [{ text: `Look into the ${leads === 1 ? "one thing" : `${leads} things`} listed under “Not explained yet”.` }] : []),
    ...more,
    close("the detections"),
  ];
}

/** The same for Today, from the confirmed threats still open in Falcon. */
export function stillToCleanUp(item: InboxItem): Todo[] {
  const { subject, investigation: inv } = item;
  const advice = inv?.decision === "true_positive" ? inv.followUps : [];
  const unsent: Todo[] = notRecorded(item) ? [{ text: "Record the verdict in Falcon. The plan in your investigation does that. If it expired, investigate again for a new one." }] : [];
  return [...unsent, ...respond(subject, subject.threats ?? subject.detections, subject.contained ? "done" : "open", advice), close("the confirmed ones")];
}

const close = (what: string): Todo => ({ text: `Close ${what} when you're finished, in Falcon or by asking in chat. A true positive stays open until then.` });

function respond(subject: Subject, covered: Covered[], isolation: "done" | "planned" | "open", suggested: string[] = []): Todo[] {
  const out: Todo[] = [];
  if (subject.kind === "host") {
    if (isolation === "done") out.push({ text: "Release the host from isolation once it's clean." });
    else if (isolation === "open") out.push({ text: "Decide whether to isolate the host, if it isn't already." });
  }
  if (suggested.length) {
    out.push(...suggested.map((text) => ({ text, suggested: true })));
  } else {
    if (has(covered, "credential access")) {
      const people = [...new Set([subject.user, ...covered.map((d) => d.user)].filter((u): u is string => Boolean(u) && !u!.endsWith("$")))];
      out.push({ text: `Reset passwords that could have been stolen${people.length ? `, starting with ${people.slice(0, 3).join(", ")}` : ", for every account used on this host"}.` });
    }
    if (has(covered, "persistence")) out.push({ text: "Remove what was set up to start again on its own, such as services, scheduled tasks and registry entries." });
    if (has(covered, "command and control")) out.push({ text: "Check whether other hosts contacted the same address." });
    if (has(covered, "lateral movement")) out.push({ text: "Check the hosts this one connected to." });
  }
  return out;
}
