"use client";

// What a write would do, in plain words, for the person deciding on it. Shown
// wherever an approval can be answered: chat, the Ask panel and "Needs you".

import { ShieldCheck } from "lucide-react";
import { CONTAIN_TOOL_NAMES, LIFT_TOOL_NAMES, describeApproval, type ApprovalTool } from "@/lib/chat/describe-approval";

/** Server-verified ground truth for the contain / lift / group-remove approval
 *  cards (S4/F5). Renders facts the route computed independently of the agent —
 *  containment provenance (did THIS workflow contain the host / add it to the
 *  group?), host role / blast radius, and the release-verification caveat — in a
 *  visually distinct block so the operator approves on evidence the model can't
 *  fabricate. Absent `tool.verified` → renders nothing. */
function VerifiedFacts({ tool }: { tool: ApprovalTool }) {
  const v = tool.verified;
  if (!v) return null;
  const isLift = LIFT_TOOL_NAMES.has(tool.name);
  const isContain = CONTAIN_TOOL_NAMES.has(tool.name);
  const isRemove = tool.name === "extras_host_group_remove_members";
  if (!isLift && !isContain && !isRemove) return null;

  const lines: { text: string; warn?: boolean; note?: boolean }[] = [];

  if (isLift || isContain) {
    const hostRole = typeof v.hostRole === "string" ? v.hostRole : null;
    const isDC = v.isDomainController === true;
    const agentContained = v.agentContained === true;
    const containedAtStart = v.containedAtStart;

    if (hostRole) {
      lines.push({ text: `Host role: ${hostRole}`, warn: isDC });
    } else if (isContain) {
      // Role capture is best-effort (S1) — a miss must NOT silently drop the
      // Domain-Controller blast-radius warning (fail-open). Fail toward caution:
      // tell the operator the role is unverified so they confirm before containing.
      lines.push({
        text: "Host role could not be verified. If this is a Domain Controller, network containment cuts off sign-ins across the whole environment — confirm before approving.",
        warn: true,
      });
    }
    if (isDC) {
      lines.push({
        text: "This host is a Domain Controller. Network containment cuts off sign-ins across the whole environment until it is released.",
        warn: true,
      });
    }
    if (agentContained) {
      lines.push({ text: "This investigation is what placed this host in containment." });
    } else if (containedAtStart === true) {
      lines.push({
        text: "This host was already contained before this investigation began — not by this workflow.",
        warn: true,
      });
    } else if (containedAtStart === false) {
      lines.push({ text: "This investigation has not placed this host in containment." });
    }
  }

  if (isRemove) {
    if (v.workflowAddedToGroup === true) {
      lines.push({
        text: "This investigation is what placed this host in the group it's being removed from.",
      });
    } else if (v.workflowAddedToGroup === false) {
      lines.push({
        text: "This investigation did not place this host in the group it's being removed from — that membership predates this engagement. Eyas will decline this removal; change it from the Falcon Console if intended.",
        warn: true,
      });
    }
  }

  // Release caveat (lift + group-remove): verification is detection-status-based,
  // Eyas may decline but never auto-releases and never overrides the Console.
  if (typeof v.releaseVerificationNote === "string" && v.releaseVerificationNote) {
    lines.push({ text: v.releaseVerificationNote, note: true });
  }

  if (lines.length === 0) return null;

  return (
    <div className="mt-3 rounded-md border border-teal-700/50 bg-teal-950/30 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-300">
        <ShieldCheck className="h-3.5 w-3.5" />
        Verified by Eyas — independent of the agent
      </div>
      <ul className="mt-1.5 space-y-1 text-[13px] leading-snug">
        {lines.map((l, i) => (
          <li
            key={i}
            className={
              l.warn
                ? "text-red-300"
                : l.note
                  ? "text-[12px] italic text-teal-200/70"
                  : "text-teal-50"
            }
          >
            {l.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A friendly write-action summary above the raw input JSON. Surfaces the
 *  highest-stakes fields (hash + indicator type for IOCs, rule-group name for
 *  firewall, etc.) so the audience reading the demo immediately understands
 *  what is about to mutate the tenant. Falls back to a generic banner. */
export default function ApprovalSummary({ tool }: { tool: ApprovalTool }) {
  const { title, rows, whatHappens, ifDenied } = describeApproval(tool);

  return (
    <div className="rounded-md border border-amber-700/60 bg-amber-950/40 px-3.5 py-3">
      <div className="text-xs font-semibold text-amber-300">
        Confirm write action
      </div>
      <div className="mt-0.5 text-[15px] font-semibold text-amber-100">{title}</div>
      {rows.length > 0 && (
        <dl className="mt-2 space-y-1 text-[13px]">
          {rows.map((r) => (
            <div key={r.label} className="flex items-baseline gap-2">
              <dt className="w-24 shrink-0 text-amber-400/80">{r.label}</dt>
              <dd
                className={`min-w-0 break-all text-amber-50 ${r.mono ? "font-mono" : ""}`}
              >
                {r.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <VerifiedFacts tool={tool} />
      {(whatHappens || ifDenied) && (
        <div className="mt-3 space-y-1.5 border-t border-amber-800/40 pt-3 text-[13px] leading-snug">
          {whatHappens && (
            <div className="flex items-baseline gap-2">
              <span className="w-20 shrink-0 text-xs text-amber-400/80">
                If approved
              </span>
              <span className="min-w-0 text-amber-50">{whatHappens}</span>
            </div>
          )}
          {ifDenied && (
            <div className="flex items-baseline gap-2">
              <span className="w-20 shrink-0 text-xs text-amber-400/80">
                If denied
              </span>
              <span className="min-w-0 text-amber-50/90">{ifDenied}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
