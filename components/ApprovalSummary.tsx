"use client";

// What a write would do, in plain words, for the person deciding on it. Shown
// wherever an approval can be answered: chat, the Ask panel and "Needs you".

import { ShieldCheck } from "lucide-react";

export type ApprovalTool = {
  name: string;
  input: Record<string, unknown>;
  /** Facts Eyas read itself, kept apart from anything the agent said. */
  verified?: Record<string, unknown>;
};

// Per-cleanup-script narration. Values are { title, what, denied }:
//   title   — short imperative shown as the dialog heading
//   what    — one-sentence "what this actually does on the host"
//   denied  — one-sentence "what happens if you say no"
// Keep these in operator language. No `extras_*` jargon, no PowerShell verbs,
// no file paths to scripts. The cleanup catalog id IS shown to the operator
// in the Script row, but the narration is the load-bearing part.
const CLEANUP_NARRATION: Record<string, { title: string; what: string; denied: string }> = {
  "host-list-wmi-persistence": {
    title: "Enumerate WMI persistence on the host",
    what: "Read-only walk of root\\subscription — lists every WMI event filter, binding, and consumer; flags suspicious entries by heuristic. No host writes, no service changes.",
    denied: "Phase 0 will be missing the WMI category — implants that persist via WMI subscription (the most common way an attacker survives a standard IR run) won't be visible in findings.",
  },
  "host-remove-wmi-persistence": {
    title: "Remove a WMI persistence entry",
    what: "Deletes the named WMI event filter and any consumers/bindings linked to it from root\\subscription. The persistence channel for that implant goes away on next reboot at the latest.",
    denied: "The WMI persistence stays. The implant survives every other cleanup primitive — kill-process, delete-folder, autorun-key removal — because none of them touch root\\subscription.",
  },
  "host-kill-process": {
    title: "Terminate a process by image name",
    what: "Sends SIGTERM-equivalent to every running process matching the image name. Files held open by that process will be releasable for delete/quarantine.",
    denied: "The process keeps running. Subsequent file/folder cleanup may fail with 'in use' if the same binary holds open handles.",
  },
  "host-quarantine-file": {
    title: "Quarantine a file (move + restrict + sidecar)",
    what: "Moves the file into C:\\ProgramData\\FalconCleanup\\quarantine with a restricted ACL and writes a SHA-256 sidecar for forensics. Reversible — bytes are preserved, not destroyed.",
    denied: "The file stays where it is. If it's an installer that's been run, the install artifacts (extracted contents, registered apps) remain regardless of whether this single binary is removed.",
  },
  "host-delete-file": {
    title: "Delete a file (irreversible)",
    what: "Permanently removes the file. No quarantine sidecar — bytes are gone.",
    denied: "The file stays. Quarantine is the safer default; only use delete when forensic preservation isn't needed.",
  },
  "host-delete-folder": {
    title: "Delete a folder tree (with locked-file fallback)",
    what: "Recursively removes the folder. Files held open by running processes are scheduled for delete on next reboot via MoveFileEx. Returns a structured report of deleted vs pending-reboot vs failed paths.",
    denied: "The folder and its contents stay. For installer-extracted toolkits, this is the most common Phase 0 miss — the extracted tree is the bigger blast radius than the original installer.",
  },
  "host-uninstall-anydesk": {
    title: "Uninstall AnyDesk fully",
    what: "Runs the official AnyDesk installer's uninstall switch, then sweeps known portable-binary paths (root-of-drive, ProgramData, Temp, AppData) including any drops outside the standard install root. Service + registry entries removed.",
    denied: "AnyDesk stays installed. Attacker-installed AnyDesk is a common persistent remote-access channel — leaving it gives the attacker continued access after the host is 'released.'",
  },
  "host-remove-ifeo-hijack": {
    title: "Remove an IFEO Debugger hijack",
    what: "Deletes the named image's Image File Execution Options registry key (both 64-bit and Wow6432 hives, plus any SilentProcessExit trigger). Refuses system-critical binaries by default.",
    denied: "The IFEO hijack stays — every time the named image runs, the attacker's Debugger value runs instead. Standard autorun sweeps don't catch IFEO entries; this is the only primitive that does.",
  },
  "host-remove-run-key": {
    title: "Remove an autorun registry value",
    what: "Deletes the named value from Run / RunOnce / Wow6432 / Winlogon roots. The autorun for that implant is gone.",
    denied: "The autorun stays — implant relaunches on next user logon.",
  },
  "host-remove-scheduled-task": {
    title: "Remove a scheduled task",
    what: "Calls schtasks /Delete on the named task. The persistence channel goes away.",
    denied: "The scheduled task stays — implant relaunches on its trigger schedule.",
  },
  "host-stop-service": {
    title: "Stop and disable a Windows service",
    what: "Stops the running service and sets its startup type to Disabled. Reversible via Set-Service.",
    denied: "The service keeps running and restarts on reboot.",
  },
  "host-delete-service": {
    title: "Delete a Windows service",
    what: "Calls sc.exe delete on the service. Service definition is gone after next reboot of the SCM.",
    denied: "The service definition remains — even if stopped, it's still registered and an attacker can re-enable it.",
  },
  "host-disable-local-user": {
    title: "Disable a local user account",
    what: "Sets the named account to Disabled. The account can't log on; existing sessions are NOT terminated by this call (use host-force-logoff for that).",
    denied: "The account stays enabled — if credentials were compromised, the attacker can keep using them.",
  },
  "host-force-logoff": {
    title: "Force-logoff active sessions for a user",
    what: "Logs the named user out of every active session on this host. Use after host-disable-local-user to terminate live sessions.",
    denied: "The user's existing sessions stay active even after the account is disabled.",
  },
  "host-block-outbound-ip": {
    title: "Block outbound traffic to an IP",
    what: "Adds a Windows Firewall outbound-block rule for the IP. Independent of network containment — survives across host group changes.",
    denied: "The C2 channel stays open even after policy quarantine. Containment severs all egress; this primitive blocks just the one IP if you want surgical isolation.",
  },
  "host-set-registry-value": {
    title: "Revert a credential-theft hardening regression",
    what: "Restores the canonical hardened value for the named registry slot (WDigest UseLogonCredential, LSA RunAsPPL, etc.). Slot-driven — no free-form registry writes.",
    denied: "The hardening regression stays. Credential dumping tools that exploit the regression keep working on this host.",
  },
  "host-reboot": {
    title: "Reboot the host",
    what: "Calls Restart-Computer -Force. Required to finalize MoveFileEx pending-delete operations and to apply some hardening reverts.",
    denied: "Pending-reboot file deletions stay on disk until the host reboots for another reason.",
  },
  "host-uninstall-cursor": {
    title: "Uninstall Cursor (unsanctioned AI tool)",
    what: "Runs Cursor's uninstaller, then sweeps install paths and AppData. Use when Shadow-AI policy has flagged Cursor on this host.",
    denied: "Cursor stays installed. The Shadow-AI policy violation persists until manually removed.",
  },
  "host-uninstall-claude-desktop": {
    title: "Uninstall Claude Desktop (unsanctioned AI tool)",
    what: "Runs the Claude Desktop uninstaller, removes the MSIX-registered app, and sweeps Downloads / AppData / WindowsApps for the package contents.",
    denied: "Claude Desktop stays installed and registered. The Shadow-AI policy violation persists until manually removed.",
  },
  "host-uninstall-ollama": {
    title: "Uninstall Ollama (unsanctioned AI tool)",
    what: "Runs Ollama's uninstaller and removes downloaded model weights from the standard model directory.",
    denied: "Ollama stays installed and any locally-cached model weights remain on disk.",
  },
  "host-uninstall-lmstudio": {
    title: "Uninstall LM Studio (unsanctioned AI tool)",
    what: "Runs LM Studio's uninstaller and removes downloaded model weights.",
    denied: "LM Studio stays installed and locally-cached model weights remain on disk.",
  },
  "host-uninstall-comfyui": {
    title: "Uninstall ComfyUI (unsanctioned AI tool)",
    what: "Removes the ComfyUI install directory and any registered Python virtual env.",
    denied: "ComfyUI stays installed.",
  },
};

// Network containment runs on eyas-mcp (`ids`); the retired sidecar names
// (`device_ids`) stay so resumed conversations still render their cards.
// Mirrors CONTAIN_TOOLS / LIFT_TOOLS in lib/chat/ir-ground-truth-pure.ts.
const CONTAIN_TOOL_NAMES: ReadonlySet<string> = new Set(["falcon_contain_hosts", "extras_host_contain"]);
const LIFT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "falcon_lift_host_containment",
  "extras_host_lift_containment",
]);

function containmentTargets(input: Record<string, unknown>): string[] {
  const raw = input.ids ?? input.device_ids;
  return Array.isArray(raw) ? raw.map(String) : [];
}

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
  const input = tool.input;
  const get = (k: string): string | undefined => {
    const v = input[k];
    return typeof v === "string" ? v : v == null ? undefined : String(v);
  };

  let title = "This will modify your Falcon tenant";
  let rows: { label: string; value: string; mono?: boolean }[] = [];
  let whatHappens: string | undefined;
  let ifDenied: string | undefined;

  if (tool.name === "falcon_add_ioc") {
    title = "Add indicator of compromise";
    const hash = get("value") ?? get("indicator") ?? "(missing)";
    const type = get("type") ?? get("indicator_type") ?? "(unspecified)";
    const action = get("action") ?? "(unspecified)";
    rows = [
      { label: "Indicator", value: hash, mono: true },
      { label: "Type", value: type },
      { label: "Action", value: action },
    ];
    if (get("description")) rows.push({ label: "Description", value: get("description")! });
    if (get("platforms")) rows.push({ label: "Platforms", value: get("platforms")! });
  } else if (tool.name === "falcon_remove_iocs") {
    title = "Remove indicators of compromise";
    const ids = get("ids") ?? get("filter") ?? "(unspecified)";
    rows = [{ label: "Targets", value: ids, mono: true }];
  } else if (tool.name === "falcon_create_firewall_rule_group") {
    title = "Create firewall rule group";
    rows = [
      { label: "Name", value: get("name") ?? "(unspecified)" },
      { label: "Enabled", value: get("enabled") ?? "(default)" },
    ];
  } else if (tool.name === "falcon_delete_firewall_rule_groups") {
    title = "Delete firewall rule groups";
    rows = [{ label: "Targets", value: get("ids") ?? "(unspecified)", mono: true }];
  } else if (tool.name.startsWith("falcon_create_ioa") || tool.name.startsWith("falcon_update_ioa")) {
    title = tool.name.includes("update") ? "Update IOA rule / group" : "Create IOA rule / group";
    rows = [{ label: "Name", value: get("name") ?? "(unspecified)" }];
  } else if (tool.name.startsWith("falcon_delete_ioa")) {
    title = "Delete IOA rule / group";
    rows = [{ label: "Targets", value: get("ids") ?? "(unspecified)", mono: true }];
  } else if (tool.name === "extras_rtr_run_patch") {
    const dryRun = String(input.dry_run ?? "true").toLowerCase() === "true";
    title = dryRun ? "Resolve patch plan (dry run)" : "Execute patch via RTR";
    const ids = Array.isArray(input.device_ids) ? (input.device_ids as string[]) : [];
    rows = [
      { label: "Script", value: get("script_id") ?? "(unspecified)", mono: true },
      { label: "Mode", value: dryRun ? "dry-run (no host I/O)" : "EXECUTE on hosts" },
      { label: "Hosts", value: String(ids.length) },
    ];
    if (ids.length > 0) {
      rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    }
    if (ids.length > 25) {
      rows.push({
        label: "Batch size",
        value: `LARGE (>${25}) — requires confirm_large_batch=true`,
      });
    }
    const params = input.params;
    if (params && typeof params === "object" && Object.keys(params).length > 0) {
      rows.push({ label: "Params", value: JSON.stringify(params), mono: true });
    }
  } else if (CONTAIN_TOOL_NAMES.has(tool.name)) {
    title = "Network-contain host(s)";
    const ids = containmentTargets(input);
    rows = [{ label: "Hosts", value: String(ids.length) }];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    whatHappens = "Severs all network communication on the host except the Falcon sensor channel. Active C2 / data egress stops immediately.";
    ifDenied = "The host stays connected to the network. Policy-level quarantine still applies its stricter prevention, but active outbound communication continues.";
  } else if (LIFT_TOOL_NAMES.has(tool.name)) {
    title = "Lift containment on host(s)";
    const ids = containmentTargets(input);
    rows = [{ label: "Hosts", value: String(ids.length) }];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    whatHappens = "Restores the host's network connectivity. The sensor channel was always available; this re-opens the rest.";
    ifDenied = "The host stays contained — operator follow-up required to release it manually from the Falcon Console.";
  } else if (tool.name === "falcon_wait_for_rtr_sessions") {
    title = "Wait until cleanup can run on the host";
    const ids = Array.isArray(input.device_ids) ? (input.device_ids as string[]) : [];
    rows = [
      { label: "Hosts", value: String(ids.length) },
      { label: "Up to", value: `${get("timeout_seconds") ?? "180"} seconds` },
    ];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    whatHappens = "Repeatedly runs a harmless test script on the host (it only prints a marker) until one succeeds, so cleanup starts only once the new quarantine policy has reached the sensor. The test script is deleted afterwards.";
    ifDenied = "Cleanup isn't started. Running it before the policy reaches the sensor can fail silently, so the workflow treats this as not ready.";
  } else if (tool.name === "extras_rtr_run_cleanup") {
    const scriptId = get("script_id") ?? "(unspecified)";
    const dryRun = String(input.dry_run ?? "true").toLowerCase() === "true";
    const ids = Array.isArray(input.device_ids) ? (input.device_ids as string[]) : [];
    const narration = CLEANUP_NARRATION[scriptId];
    title = narration?.title
      ? dryRun ? `${narration.title} (dry-run preview)` : narration.title
      : dryRun ? `Cleanup primitive (dry-run preview)` : `Run cleanup primitive on host`;
    rows = [
      { label: "Script", value: scriptId, mono: true },
      { label: "Mode", value: dryRun ? "dry-run (no host changes)" : "EXECUTE on host" },
      { label: "Hosts", value: String(ids.length) },
    ];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    const params = input.params;
    if (params && typeof params === "object" && Object.keys(params).length > 0) {
      rows.push({ label: "Params", value: JSON.stringify(params), mono: true });
    }
    if (narration && !dryRun) {
      whatHappens = narration.what;
      ifDenied = narration.denied;
    } else if (dryRun) {
      whatHappens = "Renders the script with the supplied parameters and validates against the host's catalog — no host I/O fires. The next call (dry_run=False) is what mutates the host.";
      ifDenied = "The cleanup primitive doesn't run, including the preview. Phase 2 will skip this finding.";
    }
  } else if (tool.name === "extras_create_ioa_exclusion") {
    title = "Create IOA exclusion (suppress a behavioral detection)";
    rows = [
      { label: "Pattern", value: get("pattern_id") ?? "(unspecified)" },
      { label: "Name", value: get("name") ?? "(auto)" },
      { label: "Scope", value: get("groups") ?? "(unspecified)", mono: true },
    ];
    whatHappens = "Tells the sensor to stop firing the named IOA pattern on hosts in the listed groups. The exclusion lives until manually removed.";
    ifDenied = "The IOA keeps firing. For the IR-readiness exclusion specifically, every Phase 2 cleanup primitive will be sensor-blocked and the workflow will silently no-op.";
  } else if (tool.name === "extras_create_ml_exclusion") {
    title = "Create ML exclusion (suppress an ML conviction)";
    rows = [
      { label: "Pattern", value: get("value") ?? get("pattern") ?? "(unspecified)", mono: true },
      { label: "Scope", value: get("groups") ?? "(unspecified)" },
    ];
    whatHappens = "Tells the sensor to stop convicting on the named ML pattern in scope. Matched files won't be quarantined or alerted on.";
    ifDenied = "The ML conviction keeps firing — every matching file will be quarantined by the sensor.";
  } else if (tool.name === "extras_host_group_add_members") {
    title = "Move host(s) into a host group";
    const ids = Array.isArray(input.device_ids) ? (input.device_ids as string[]) : [];
    rows = [
      { label: "Group", value: get("group_id") ?? "(unspecified)", mono: true },
      { label: "Hosts", value: String(ids.length) },
    ];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    whatHappens = "Adds the host(s) to the named static group. Whatever prevention policy / response policy / sensor update policy is bound to that group will take effect after sensor propagation (typically 60–90s).";
    ifDenied = "The host stays in its current groups. For an IR Phase 1 quarantine call, denial leaves the host in its original (production) prevention policy.";
  } else if (tool.name === "extras_host_group_remove_members") {
    title = "Remove host(s) from a host group";
    const ids = Array.isArray(input.device_ids) ? (input.device_ids as string[]) : [];
    rows = [
      { label: "Group", value: get("group_id") ?? "(unspecified)", mono: true },
      { label: "Hosts", value: String(ids.length) },
    ];
    if (ids.length > 0) rows.push({ label: "Sample", value: ids.slice(0, 3).join(", "), mono: true });
    whatHappens = "Removes the host(s) from the named group. Policies bound to that group stop applying after sensor propagation.";
    ifDenied = "The host stays in the group. For an IR Phase 4 release, denial leaves the host in quarantine.";
  } else if (tool.name === "extras_ir_close_remediated") {
    const remediated = Array.isArray(input.remediated) ? (input.remediated as unknown[]) : [];
    title = "Close detections matched by the IR ledger";
    rows = [
      { label: "Host", value: get("device_id") ?? "(unspecified)", mono: true },
      { label: "Verdict", value: get("verdict") ?? "true_positive" },
      { label: "Ledger entries", value: String(remediated.length) },
    ];
    whatHappens = "Walks every open detection on the host and closes ONLY those whose evidence intersects an entry in the supplied remediation ledger. Each close carries per-id evidence linking it to the specific ledger entry that justified it.";
    ifDenied = "Detections stay open. The ledger is preserved — operator can review the entries and close manually from the queue.";
  } else if (tool.name === "extras_ir_close_untouched_originals") {
    title = "Close detections the IR workflow didn't remediate";
    rows = [
      { label: "Host", value: get("device_id") ?? "(unspecified)", mono: true },
      { label: "Verdict", value: get("verdict") ?? "(unspecified)" },
      { label: "Open before", value: get("before_iso") ?? "(unspecified)", mono: true },
    ];
    whatHappens = "Closes every detection on this host that is still open and was raised before the engagement began. These are the original detections no remediation touched; they block release until closed. Anything raised during the engagement is left alone.";
    ifDenied = "Those detections stay open and the host stays held in quarantine.";
  } else if (tool.name === "extras_close_all_open_detections_on_host") {
    title = "Bulk-close every open detection on the host";
    rows = [
      { label: "Host", value: get("device_id") ?? "(unspecified)", mono: true },
      { label: "Verdict", value: get("verdict") ?? "(unspecified)" },
    ];
    if (input.include_multi_host === true) {
      rows.push({ label: "Multi-host alerts", value: "also closed — they leave the other hosts' queues too" });
    }
    whatHappens = "Closes every open detection on this host with the supplied verdict — no ledger matching, no per-id audit trail. Out-of-band rescue lane for queue drain.";
    ifDenied = "Detections stay open for individual review.";
  } else if (tool.name === "falcon_update_detections") {
    const ids = Array.isArray(input.ids) ? (input.ids as string[]) : [];
    const addTags = Array.isArray(input.add_tags) ? (input.add_tags as string[]) : [];
    const verdict = addTags.find((t) => t === "true_positive" || t === "false_positive" || t === "ignored");
    title = verdict ? "Record a detection verdict" : "Update detections";
    rows = [{ label: "Detections", value: String(ids.length) }];
    if (get("status")) rows.push({ label: "Status", value: get("status") ?? "" });
    if (verdict) rows.push({ label: "Verdict", value: verdict });
    const otherTags = addTags.filter((t) => t !== verdict);
    if (otherTags.length > 0) rows.push({ label: "Add tags", value: otherTags.join(", ") });
    if (get("append_comment")) rows.push({ label: "Comment", value: get("append_comment") ?? "" });
    const assignee = get("assign_to_name") ?? get("assign_to_user_id") ?? get("assign_to_uuid");
    if (assignee) rows.push({ label: "Assign to", value: assignee });
    if (input.unassign === true) rows.push({ label: "Assignee", value: "removed" });
    whatHappens = "Updates the listed detections in Falcon: status, verdict tag, comment or assignee as shown. Changes are recorded in Falcon's audit log.";
    ifDenied = "The detections stay as they are.";
  } else if (tool.name === "falcon_execute_workflow") {
    title = "Run a Fusion workflow";
    rows = [
      { label: "Workflow", value: get("definition_id") ?? get("name") ?? "(unspecified)", mono: Boolean(get("definition_id")) },
    ];
    const params = input.parameters;
    if (params && typeof params === "object" && Object.keys(params as object).length > 0) {
      rows.push({ label: "Input", value: JSON.stringify(params), mono: true });
    }
    whatHappens = "Starts the workflow once with the input shown. Whatever the workflow does (notifications, host actions, tickets) happens.";
    ifDenied = "The workflow doesn't run.";
  } else if (tool.name === "extras_shadow_ai_adopt_prevention") {
    title = "Adopt the Shadow-AI prevention bundle";
    rows = [
      { label: "Policy", value: get("policy_id") ?? "(unspecified)", mono: true },
    ];
    whatHappens = "Creates (or refreshes) the Shadow-AI Custom IOA rule group + rules and binds it to the named Prevention Policy. Once that policy is attached to a host group, every covered host blocks the catalog of unsanctioned AI tool installers + launches.";
    ifDenied = "Shadow-AI rules don't get adopted on this tenant. Hosts continue to allow Claude Setup, Cursor, Ollama, etc. installations.";
  } else if (tool.name === "extras_create_quarantine_host_group") {
    title = "Create the IR quarantine host group";
    rows = [
      { label: "Name", value: get("name") ?? "Project Eyas - IR Quarantine" },
      { label: "Type", value: "static" },
    ];
    whatHappens = "Creates a new empty static host group on this tenant with the canonical app-managed naming. After this, save the returned id as the IR quarantine group on the active environment, then run extras_provision_quarantine_policy to attach the prevention policies.";
    ifDenied = "No new host group is created. You can paste an existing group id in Settings instead and skip directly to provisioning.";
  } else if (tool.name === "extras_teardown_project_eyas_managed") {
    const live = input.dry_run === false;
    title = live ? "Tear down every Project Eyas object on this tenant" : "Preview a Project Eyas teardown (no changes)";
    rows = [{ label: "Mode", value: live ? "EXECUTE — deletes objects" : "dry run — lists what would be removed" }];
    whatHappens = live
      ? "Detaches, disables and deletes every Project Eyas prevention policy, deletes the Project Eyas Shadow-AI rule groups and the IR-readiness exclusion, then deletes the IR Quarantine and Shadow-AI Banned host groups. Hosts in those groups fall back to their other policies. This cannot be undone; re-run the /config setup cards to start again."
      : "Lists the Project Eyas host groups, prevention policies, rule groups and exclusions a teardown would remove. Nothing is changed.";
    ifDenied = live ? "Nothing is deleted." : "No preview is produced.";
  } else if (tool.name === "extras_delete_prevention_policy") {
    title = "Delete a prevention policy";
    rows = [{ label: "Policy", value: get("prevention_policy_id") ?? "(unspecified)", mono: true }];
    whatHappens = "Disables and deletes the policy. It must already be detached from every host group. This cannot be undone.";
    ifDenied = "The policy stays.";
  } else if (tool.name === "extras_delete_ioa_rule_group") {
    title = "Delete a Custom IOA rule group";
    rows = [
      { label: "Rule group", value: get("rule_group_id") ?? "(unspecified)", mono: true },
      { label: "Comment", value: get("comment") ?? "Project Eyas teardown" },
    ];
    whatHappens = "Deletes the rule group and its rules. Falcon refuses if a prevention policy still uses it. This cannot be undone.";
    ifDenied = "The rule group stays.";
  } else if (tool.name === "extras_detach_prevention_policy_from_host_group") {
    title = "Detach a prevention policy from a host group";
    rows = [
      { label: "Policy", value: get("prevention_policy_id") ?? "(unspecified)", mono: true },
      { label: "Host group", value: get("host_group_id") ?? "(unspecified)", mono: true },
    ];
    whatHappens = "Removes the named prevention policy from the named host group via the Falcon Prevention Policies API (action_name=remove-host-group). The policy itself is NOT deleted; it stays attached to its other host groups. Hosts in the named group fall to their next-precedence policy on next sensor heartbeat.";
    ifDenied = "The policy stays attached to this group. If a host is in both this group and the IR Quarantine / Shadow-AI Banned groups, the legacy policy can still apply via precedence depending on rank ordering.";
  } else if (tool.name === "extras_create_shadow_ai_banned_host_group") {
    title = "Create the Shadow-AI Banned host group";
    rows = [
      { label: "Name", value: get("name") ?? "Project Eyas - Shadow-AI Banned" },
      { label: "Type", value: "static" },
    ];
    whatHappens = "Creates a new empty static host group with the canonical app-managed naming. After this, save the returned id as the Shadow-AI banned group on the active environment, then run extras_provision_shadow_ai_banned_policy to attach the prevention policies + Shadow-AI rule group.";
    ifDenied = "No new host group is created. You can paste an existing group id in Settings instead and skip directly to provisioning.";
  } else if (tool.name === "extras_provision_shadow_ai_banned_policy") {
    const mode = get("mode") ?? "adopt";
    title = mode === "create_dedicated"
      ? "Create dedicated Shadow-AI Banned prevention policies (per platform)"
      : "Adopt + standardize Shadow-AI Banned prevention policies (per platform)";
    rows = [
      { label: "Group", value: get("host_group_id") ?? "(unspecified)", mono: true },
      { label: "Mode", value: mode },
      { label: "Platforms", value: "Windows, macOS, Linux" },
      { label: "Sliders", value: "every detection/prevention slider → AGGRESSIVE" },
      { label: "Toggles", value: "every behavioral toggle → enabled" },
      { label: "Precedence", value: "above standard, below IR Quarantine" },
    ];
    if (mode === "create_dedicated") {
      whatHappens = "Per platform: creates a brand-new prevention policy bound only to the Shadow-AI Banned host group, pushes AGGRESSIVE sliders + enabled toggles, sets precedence above your standard policies (so it wins for hosts in this group) but below IR Quarantine (so an IR'd host still gets IR posture). Returns follow-up calls to attach the Shadow-AI Custom IOA rule group — that's a separate approval per policy.";
      ifDenied = "No new prevention policies are created. Hosts added to the Shadow-AI Banned group won't actually have AI tooling blocked until policies are provisioned.";
    } else {
      whatHappens = "Per platform: adopts the existing single-group prevention policy if any (renames to canonical naming) or attaches a fresh canonical policy if none exists; pushes AGGRESSIVE sliders + enabled toggles; sets precedence above standard, below IR Quarantine. Returns follow-up calls to attach the Shadow-AI Custom IOA rule group (separate approval per policy).";
      ifDenied = "Existing prevention policy stays as-is. Hosts added to the Shadow-AI Banned group won't have AI tooling blocked.";
    }
  } else if (tool.name === "extras_provision_quarantine_policy") {
    const mode = get("mode") ?? "adopt";
    title = mode === "create_dedicated"
      ? "Create dedicated IR-quarantine prevention policies (per platform)"
      : "Adopt + standardize IR-quarantine prevention policies (per platform)";
    rows = [
      { label: "Group", value: get("host_group_id") ?? "(unspecified)", mono: true },
      { label: "Mode", value: mode },
      { label: "Platforms", value: "Windows, macOS, Linux" },
      { label: "Sliders", value: "every detection/prevention slider → AGGRESSIVE" },
      { label: "Toggles", value: "every behavioral toggle → enabled" },
    ];
    if (mode === "create_dedicated") {
      whatHappens = "Per platform: creates a brand-new prevention policy bound only to the named host group, pushes every detection/prevention slider to AGGRESSIVE, enables every behavioral toggle (script monitoring, encoded-command, volume-shadow-copy protection, etc.), leaves any existing shared policy alone. Then verifies the IR-readiness IOA exclusion is in place (returns a separate follow-up call to create it if missing — exclusions are their own approval).";
      ifDenied = "No new prevention policies are created. Without provisioning, IR cleanup primitives can run against weaker enforcement than intended and Phase 3 verification can't distinguish 'cleanup ran but finding regenerated' from 'cleanup never executed'.";
    } else {
      whatHappens = "Per platform: adopts the existing single-group prevention policy if any (renames to canonical naming), or attaches a fresh canonical policy if none exists; pushes every detection/prevention slider to AGGRESSIVE; enables every behavioral toggle (script monitoring, encoded-command, volume-shadow-copy protection, etc.); verifies the IR-readiness IOA exclusion is in place.";
      ifDenied = "Existing prevention policy stays as-is. IR cleanup primitives may not run reliably until the policy is provisioned.";
    }
  }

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
