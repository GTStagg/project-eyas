"use client";

import { Sparkles } from "lucide-react";
import HostGroupSetupCard, {
  PolicyBadge,
  StatusPanel,
  type SetupAction,
  type SetupCardConfig,
  type SetupDiagnostic,
  type SetupPolicy,
} from "@/components/HostGroupSetupCard";

// Sister card to IrQuarantineSetupCard. Same per-state CTA pattern, same
// chat-primer hand-off, same "managed by Eyas" / "shared with other groups"
// badges (all in HostGroupSetupCard). Reads from /api/shadow-ai-banned/diagnose.

type FollowUp = {
  tool: string;
  args: Record<string, unknown>;
  platform: string;
  missing_rules?: string[];
};

type Diagnostic = Omit<SetupDiagnostic, "case" | "policies" | "recommended_action"> & {
  case?:
    | "no_group_id"
    | "group_missing"
    | "A_no_policy"
    | "B_dedicated_single_group"
    | "C_shared_policy"
    | "rules_incomplete"
    | "ready";
  policies?: Array<
    SetupPolicy & {
      rule_group_bound: boolean;
      rules_in_group?: number;
      rules_expected?: number;
      rules_missing?: string[];
    }
  >;
  rule_group_attached?: boolean;
  recommended_action?: (SetupAction & { follow_up_tool_calls?: FollowUp[] }) | null;
};

function primerFor(a: NonNullable<Diagnostic["recommended_action"]>): string | null {
  if (a.tool === "extras_create_shadow_ai_banned_host_group") {
    const name = (a.args.name as string) || "Project Eyas - Shadow-AI Banned";
    return (
      `Create the Shadow-AI Banned host group on this tenant. Call ` +
      `extras_create_shadow_ai_banned_host_group with name="${name}". The new group id is saved to the active environment automatically. Then continue straight on with extras_provision_shadow_ai_banned_policy using that host_group_id (no manual /config step needed).`
    );
  }
  if (a.tool === "extras_provision_shadow_ai_banned_policy") {
    const groupId = a.args.host_group_id as string;
    const mode = (a.args.mode as string) || "adopt";
    return (
      `Provision the Shadow-AI Banned prevention policies on this tenant. Call ` +
      `extras_provision_shadow_ai_banned_policy with host_group_id="${groupId}" and mode="${mode}". ` +
      `Per platform (Windows, macOS, Linux), this ${mode === "create_dedicated" ? "creates dedicated policies" : "adopts the existing single-group policy or attaches a fresh canonical one"}, ` +
      `pushes AGGRESSIVE sliders + enabled toggles, and sets precedence above standard / below IR Quarantine. ` +
      `Then for each follow_up_tool_call returned, fire extras_shadow_ai_adopt_prevention with those args (separate approval) so the Shadow-AI rule group is authored and bound to the new policies.`
    );
  }
  if (a.tool === "extras_shadow_ai_adopt_prevention" && a.follow_up_tool_calls?.length) {
    // Rule corpus refresh — multi-call. Fire one extras_shadow_ai_adopt_prevention
    // per affected platform.
    const callList = a.follow_up_tool_calls
      .map(
        (c) =>
          `extras_shadow_ai_adopt_prevention with prevention_policy_id="${c.args.prevention_policy_id}", ` +
          `platform="${c.args.platform}", mode="${c.args.mode || "block"}", comment="${c.args.comment}"`,
      )
      .join("; ");
    return `Refresh the Shadow-AI rule corpus on this tenant — some rules from the per-platform corpus aren't in the rule groups (the previous adoption run authored a partial set). Fire each of these calls (separate approvals): ${callList}. The tool is idempotent — already-present rules dedupe by name; only the missing rules will be authored.`;
  }
  return null;
}

const config: SetupCardConfig<Diagnostic> = {
  icon: Sparkles,
  title: "Blocking AI tools",
  intro: (
    <>
      AI tools are allowed everywhere except on hosts you put in the banned group. This sets up that group, its policies and the blocking rules.
    </>
  ),
  diagnoseEndpoint: "/api/shadow-ai-banned/diagnose",
  adoptEndpoint: "/api/shadow-ai-banned/adopt",
  applyEndpoint: "/api/environments/active/shadow-ai-banned-group",
  defaultGroupName: "Project Eyas - Shadow-AI Banned",
  applyLabel: "Or paste the group ID",
  noGroupText:
    "No banned group is set yet. Create one below, or use one you already have.",
  casePill: {
    no_group_id: { label: "Not set up", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    group_missing: { label: "Group missing", cls: "border-red-800/60 bg-red-950/30 text-red-200" },
    A_no_policy: { label: "Needs a policy", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    B_dedicated_single_group: { label: "Needs a stricter policy", cls: "border-sky-800/60 bg-sky-950/30 text-sky-200" },
    C_shared_policy: { label: "Needs its own policy", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    rules_incomplete: { label: "Some rules missing", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    ready: { label: "Ready", cls: "border-emerald-800/60 bg-emerald-950/30 text-emerald-200" },
  },
  primerFor,
  policyBadges: (p) => (
    <>
      {p.rule_group_bound && <PolicyBadge tone="emerald">Rules in place</PolicyBadge>}
      {p.rules_in_group !== undefined && p.rules_expected !== undefined && (
        <PolicyBadge
          tone={p.rules_missing && p.rules_missing.length > 0 ? "amber" : "neutral"}
          title={p.rules_missing?.length ? `Missing: ${p.rules_missing.join(", ")}` : undefined}
        >
          {p.rules_in_group}/{p.rules_expected} rules
        </PolicyBadge>
      )}
    </>
  ),
  statusPanel: (data) => (
    <StatusPanel title="Blocking rules">
      {data.rule_group_attached
        ? "In place for hosts in the banned group."
        : "Missing. AI tools won't be blocked on banned hosts until they're added. You'll approve each one."}
    </StatusPanel>
  ),
  actionText: {
    extras_create_shadow_ai_banned_host_group: { title: "Create the banned group", text: "Makes an empty group in Falcon, then sets up its policies." },
    extras_provision_shadow_ai_banned_policy: {
      title: "Set up the banned group's policies",
      text: "Renames the group's own policies and sets them to the strictest level. If it has none, or shares them with other groups, new ones are created instead. Then adds the blocking rules.",
    },
    extras_shadow_ai_adopt_prevention: { title: "Add the missing rules", text: "Adds only the blocking rules that aren't there yet." },
  },
  readyText: "Everything is in place. Add a host to the banned group from Hosts to block AI tools on it.",
};

export default function ShadowAiBannedSetupCard() {
  return <HostGroupSetupCard config={config} />;
}
