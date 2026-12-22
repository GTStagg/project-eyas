"use client";

import { ShieldAlert } from "lucide-react";
import HostGroupSetupCard, {
  StatusPanel,
  type SetupAction,
  type SetupCardConfig,
  type SetupDiagnostic,
  type SetupPolicy,
} from "@/components/HostGroupSetupCard";

// IR quarantine setup card — surfaced on /config so the operator can
// stand up (or migrate to) the canonical app-managed quarantine artifacts
// without leaving the app. Reads state from /api/ir-quarantine/diagnose; the
// shared card (HostGroupSetupCard) renders it.

type Diagnostic = Omit<SetupDiagnostic, "case" | "policies"> & {
  case?:
    | "no_group_id"
    | "group_missing"
    | "A_no_policy"
    | "B_dedicated_single_group"
    | "C_shared_policy"
    | "ready";
  policies?: Array<
    SetupPolicy & {
      settings_summary: Record<string, { detection: string | null; prevention: string | null }>;
    }
  >;
  ir_readiness_exclusion_present?: boolean;
};

function primerFor(a: SetupAction): string | null {
  if (a.tool === "extras_create_quarantine_host_group") {
    const name = (a.args.name as string) || "Project Eyas - IR Quarantine";
    return (
      `Create the IR quarantine host group on this tenant. Call ` +
      `extras_create_quarantine_host_group with name="${name}". The new group id is saved to the active environment automatically. Then continue straight on with extras_provision_quarantine_policy using that host_group_id (no manual /config step needed).`
    );
  }
  if (a.tool === "extras_provision_quarantine_policy") {
    const groupId = a.args.host_group_id as string;
    const mode = (a.args.mode as string) || "adopt";
    return (
      `Provision the IR quarantine prevention policies on this tenant. Call ` +
      `extras_provision_quarantine_policy with host_group_id="${groupId}" and mode="${mode}". ` +
      `Per platform (Windows, macOS, Linux), this ${mode === "create_dedicated" ? "creates dedicated policies" : "adopts the existing single-group policy or attaches a fresh canonical one"}, ` +
      `pushes AGGRESSIVE prevention sliders, and verifies the IR-readiness IOA exclusion. ` +
      `If the verification step returns a follow_up_tool_call, fire extras_create_ioa_exclusion with those args (separate approval).`
    );
  }
  return null;
}

const config: SetupCardConfig<Diagnostic> = {
  icon: ShieldAlert,
  title: "Incident response",
  intro: (
    <>
      A quarantine group with strict prevention policies for Windows, macOS and Linux, and one exclusion so cleanup scripts can run on isolated hosts.
    </>
  ),
  diagnoseEndpoint: "/api/ir-quarantine/diagnose",
  adoptEndpoint: "/api/ir-quarantine/adopt",
  applyEndpoint: "/api/environments/active/ir-quarantine-group",
  defaultGroupName: "Project Eyas - IR Quarantine",
  applyLabel: "Or paste the group ID",
  noGroupText:
    "No quarantine group is set yet. Create one below, or use one you already have.",
  casePill: {
    no_group_id: { label: "Not set up", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    group_missing: { label: "Group missing", cls: "border-red-800/60 bg-red-950/30 text-red-200" },
    A_no_policy: { label: "Needs a policy", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    B_dedicated_single_group: { label: "Needs a stricter policy", cls: "border-sky-800/60 bg-sky-950/30 text-sky-200" },
    C_shared_policy: { label: "Needs its own policy", cls: "border-amber-800/60 bg-amber-950/30 text-amber-200" },
    ready: { label: "Ready", cls: "border-emerald-800/60 bg-emerald-950/30 text-emerald-200" },
  },
  primerFor,
  statusPanel: (data) => (
    <StatusPanel title="Cleanup exclusion">
      {data.ir_readiness_exclusion_present
        ? "In place. Cleanup scripts can run on isolated hosts."
        : "Missing. Falcon will block cleanup scripts until it's added. You'll approve it separately."}
    </StatusPanel>
  ),
  actionText: {
    extras_create_quarantine_host_group: { title: "Create the quarantine group", text: "Makes an empty group in Falcon, then sets up its policies." },
    extras_provision_quarantine_policy: {
      title: "Set up the quarantine policies",
      text: "Renames the group's own policies and sets them to the strictest level. If it has none, or shares them with other groups, new ones are created instead. Also adds the cleanup exclusion if it's missing.",
    },
  },
  readyText: "Everything is in place.",
};

export default function IrQuarantineSetupCard() {
  return <HostGroupSetupCard config={config} />;
}
