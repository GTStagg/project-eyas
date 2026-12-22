"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

// Authoritative mapping: Falcon console scope row → which surfaces in this
// app the scope unlocks. The console-name column should match what shows
// up in Falcon → Support → API Clients and Keys; the read/write column
// reflects what the underlying FalconPy methods actually need (write
// implies r/w, read is enough for read-only surfaces).
//
// Keep this list as the SINGLE SOURCE OF TRUTH for "what scopes does this
// app need." Cross-checked against `CLAUDE.md` "Falcon scope" section and
// the live probe (`node scripts/falcon-scope-probe.mjs --all`).

type Tier = "core" | "discover" | "cases" | "falcon011" | "intel" | "identity" | "aidr" | "cloud" | "optional";

type ScopeRow = {
  consoleName: string;
  read: boolean;
  write: boolean;
  unlocks: string;
};

const SCOPES: Record<Tier, ScopeRow[]> = {
  core: [
    { consoleName: "Alerts", read: true, write: true, unlocks: "Detections, and marking them true or false positive or closed" },
    { consoleName: "Detections", read: true, write: false, unlocks: "Older detections API" },
    { consoleName: "Hosts", read: true, write: true, unlocks: "Hosts, and isolating them" },
    { consoleName: "Host Group", read: true, write: true, unlocks: "Quarantine groups during incident response" },
    { consoleName: "Real Time Response", read: true, write: true, unlocks: "Cleanup scripts" },
    { consoleName: "Real Time Response (Admin)", read: true, write: true, unlocks: "Patching and cleanup scripts" },
    { consoleName: "Vulnerabilities", read: true, write: false, unlocks: "Vulnerabilities and patch plans" },
    { consoleName: "Indicators (Custom)", read: true, write: true, unlocks: "Blocking or allowing hashes, domains and IPs" },
    { consoleName: "Custom IOA Rules", read: true, write: true, unlocks: "Custom behaviour rules" },
    { consoleName: "Firewall Management", read: true, write: true, unlocks: "Firewall rules" },
    { consoleName: "Sensor Usage", read: true, write: false, unlocks: "Sensor counts" },
    { consoleName: "Scheduled Reports", read: true, write: false, unlocks: "Scheduled reports" },
    { consoleName: "NGSIEM (Investigate)", read: true, write: true, unlocks: "Log search, process trees and host changes. Starting a search needs write" },
    { consoleName: "NGSIEM Data Connections API", read: true, write: false, unlocks: "Log sources on Log search" },
    { consoleName: "NGSIEM Parsers", read: true, write: false, unlocks: "Parser count on Log search" },
    { consoleName: "NGSIEM Lookup Files", read: true, write: false, unlocks: "Lookup file count on Log search" },
  ],
  // Falcon Discover asset/account/application inventory — backs the /discover
  // surface. The 2026-06-08 live probe (scripts/falcon-scope-probe.mjs)
  // confirmed all four Discover read endpoints (applications / hosts / accounts
  // / logins) return 200 on a test tenant, so the capability is real. The
  // CONSOLE LABEL is edition-dependent and uncertain — on that tenant it is
  // believed to be "Assets" (there is no "Exposure Management" row); older
  // editions label it "Falcon Discover". If the row below doesn't match your
  // console's API-scope list, grant the closest asset-inventory equivalent.
  discover: [
    { consoleName: "Assets (Falcon Discover)", read: true, write: false, unlocks: "Assets: devices, apps and accounts" },
  ],
  // New in falcon-mcp 0.10.0 (replaced the removed Incidents module).
  // Scope names per the upstream cases module's documented requirements:
  // Cases:read, Cases:write, Case Templates:read. /cases ships staged —
  // without these the nav item hides and the page shows a scope-pending
  // banner — so granting them is the single switch that lights it up.
  cases: [
    { consoleName: "Cases", read: true, write: true, unlocks: "Cases, and creating or updating them" },
    { consoleName: "Case Templates", read: true, write: false, unlocks: "Creating cases from a template" },
  ],
  // New in falcon-mcp 0.11.0 (quarantine, correlationrules, dataprotection
  // modules). Each backs a staged decision-doc surface — without the scope the
  // nav item hides and the page shows a scope-pending banner. Writes on
  // quarantine + correlation are approval-gated in chat.
  falcon011: [
    { consoleName: "Quarantine", read: true, write: true, unlocks: "Quarantined files, and releasing or deleting them" },
    { consoleName: "Correlation Rules", read: true, write: true, unlocks: "Correlation rules, and changing them" },
    { consoleName: "Data Protection", read: true, write: true, unlocks: "Data protection, and creating policies" },
  ],
  intel: [
    { consoleName: "Falcon Intelligence: Actors", read: true, write: false, unlocks: "Adversaries and threat reports" },
    { consoleName: "Falcon Intelligence: Indicators", read: true, write: false, unlocks: "Checking what Falcon already knows about a hash, IP or domain" },
    { consoleName: "Monitoring Rules (Falcon Intelligence Recon)", read: true, write: false, unlocks: "Leaked data" },
    { consoleName: "MalQuery", read: true, write: false, unlocks: "MalQuery" },
    { consoleName: "Threat Graph", read: true, write: false, unlocks: "Indicator lookups for file hashes" },
    { consoleName: "Workflow", read: true, write: true, unlocks: "Workflows, and running them" },
  ],
  identity: [
    { consoleName: "Identity Protection Sensors", read: true, write: false, unlocks: "Domain controller sensors on Identity" },
    { consoleName: "Identity Protection Entities", read: true, write: false, unlocks: "Risky users" },
    { consoleName: "Identity Protection Detections", read: true, write: false, unlocks: "Identity detections" },
    { consoleName: "Identity Protection Timeline", read: true, write: false, unlocks: "A user's recent activity" },
  ],
  // New in falcon-mcp 0.19.0 (Guardian module — the AIDR platform surface).
  // 25 read-only tools for AI-agent activity; backs the dashboard "AI agent
  // activity" tile. Staged — without AIDR:read the tile hides and the panel
  // reports scope-pending.
  aidr: [
    { consoleName: "AIDR", read: true, write: false, unlocks: "AI agents on AI use" },
  ],
  // New in falcon-mcp 0.10.0 (cloud + shield modules). Agent-reachable in
  // chat only — no dedicated page — so read-only and entirely optional;
  // unset scopes just return a scope-pending notice. Console scope names
  // derived from the FalconPy operations the modules call (cspm_evaluations
  // → Cloud Security API Detections; cloud_security_assets → Cloud Security
  // API Assets; *SuppressionRules → Cloud Security API Detections write;
  // ReadContainerCombined → Falcon Container Image; container kubernetes →
  // Kubernetes Protection; SHIELD *V3 → Falcon Shield). CrowdStrike has
  // renamed Cloud Security scopes across editions — match against your
  // tenant's actual API-scope list if a label differs.
  cloud: [
    { consoleName: "Cloud Security API Detections", read: true, write: true, unlocks: "Cloud misconfigurations and suppression rules" },
    { consoleName: "Cloud Security API Assets", read: true, write: false, unlocks: "Cloud assets" },
    { consoleName: "Cloud Security Policies", read: true, write: false, unlocks: "Compliance frameworks" },
    { consoleName: "Falcon Container Image", read: true, write: false, unlocks: "Container image vulnerabilities" },
    { consoleName: "Kubernetes Protection", read: true, write: false, unlocks: "Kubernetes containers" },
    { consoleName: "Falcon Shield (SaaS Security)", read: true, write: false, unlocks: "SaaS security checks and alerts" },
  ],
  optional: [
    { consoleName: "CAO Hunting", read: true, write: false, unlocks: "Hunting guides from CrowdStrike" },
    // eyas-mcp falconcomplete module (6f0b394). Read-only in Eyas: the three
    // Message Center writes are held back at the bridge, so write isn't needed.
    { consoleName: "Message Center", read: true, write: false, unlocks: "Falcon Complete and Support messages" },
    { consoleName: "Falcon Complete Dashboards", read: true, write: false, unlocks: "Falcon Complete activity counts" },
  ],
};

// Console scope name → the live capability key reported by /api/health for the
// ACTIVE environment. Only the staged / optional surfaces are probed per-env
// (that's where availability actually varies); the core scopes are baseline —
// the app doesn't function without them and they aren't probed individually, so
// they're intentionally unmapped and render as "not checked" rather than a
// misleading red. Keys must match FalconMcpCapabilities (lib/health.ts).
const CAP_BY_CONSOLE: Record<string, string> = {
  Cases: "cases",
  "Case Templates": "cases",
  "Assets (Falcon Discover)": "discover",
  Quarantine: "quarantine",
  "Correlation Rules": "correlationRules",
  "Data Protection": "dataProtection",
  "Falcon Intelligence: Actors": "intel",
  "Falcon Intelligence: Indicators": "intel",
  "Monitoring Rules (Falcon Intelligence Recon)": "recon",
  MalQuery: "malQuery",
  "Threat Graph": "threatGraph",
  Workflow: "workflows",
  "Identity Protection Sensors": "idp",
  "Identity Protection Entities": "idp",
  "Identity Protection Detections": "idp",
  "Identity Protection Timeline": "idp",
  AIDR: "guardian",
};

export type ScopeCapStates = Record<string, boolean | undefined>;

function ScopeBlip({ state }: { state: boolean | undefined }) {
  const cls =
    state === true
      ? "bg-emerald-400"
      : state === false
        ? "bg-red-500"
        : "bg-neutral-700";
  const title =
    state === true
      ? "Available on the active environment"
      : state === false
        ? "Not granted on the active environment"
        : "Not checked (baseline / core scope, or no live probe)";
  return (
    <span
      className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${cls}`}
      title={title}
      aria-label={title}
    />
  );
}

function TierBlock({
  title,
  rows,
  capStates,
}: {
  title: string;
  rows: ScopeRow[];
  capStates?: ScopeCapStates;
}) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-neutral-300">
        {title}
      </div>
      <ul className="space-y-1.5">
        {rows.map((s) => (
          <li
            key={s.consoleName}
            className="grid grid-cols-[1fr_auto] gap-x-3 rounded border border-neutral-900 bg-neutral-950/60 px-2.5 py-1.5"
          >
            <div className="flex min-w-0 items-start gap-2">
              {capStates && <ScopeBlip state={capStates[CAP_BY_CONSOLE[s.consoleName]]} />}
              <div className="min-w-0">
                <div className="font-mono text-[12px] text-neutral-200">{s.consoleName}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-neutral-500">{s.unlocks}</div>
              </div>
            </div>
            <div className="flex shrink-0 items-start gap-1 pt-0.5">
              {s.read && (
                <span className="rounded border border-neutral-700 bg-neutral-900 px-1 py-0.5 text-xs text-neutral-300">
                  read
                </span>
              )}
              {s.write && (
                <span className="rounded border border-amber-900/60 bg-amber-950/40 px-1 py-0.5 text-xs text-amber-200">
                  write
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ScopeChecklist({
  initiallyOpen = false,
  capStates,
  envName,
}: {
  initiallyOpen?: boolean;
  /** Live per-environment capability map from /api/health. When provided, each
   *  mappable scope row shows a green/red/neutral availability blip. Omitted on
   *  the pre-registration /register surface (nothing to probe yet). */
  capStates?: ScopeCapStates;
  envName?: string;
} = {}) {
  const [open, setOpen] = useState(initiallyOpen);

  return (
    <div className="rounded-md border border-neutral-800 bg-neutral-950/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-neutral-200 hover:bg-neutral-900/40"
      >
        <span className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="h-4 w-4 text-neutral-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-neutral-500" />
          )}
          <span>Which Falcon permissions does Eyas use?</span>
        </span>
        <span className="text-xs text-neutral-500">
          {open ? "Hide" : "Show"}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-neutral-800 px-3 py-3">
          <p className="text-[12px] leading-snug text-neutral-400">
            Tick these on your API client in Falcon, under Support, API Clients and Keys. Pages without their permission stay hidden, and you can add more at any time.
          </p>

          {capStates && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded border border-neutral-900 bg-neutral-950/60 px-2.5 py-2 text-[11px] text-neutral-400">
              <span className="text-neutral-500">
                Availability on{" "}
                <span className="text-neutral-300">{envName ?? "the active environment"}</span>:
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" /> Available
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-red-500" /> Not granted
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-neutral-700" /> Not checked
              </span>
            </div>
          )}

          <TierBlock title="Endpoint security, recommended for everyone" rows={SCOPES.core} capStates={capStates} />
          <TierBlock title="Assets" rows={SCOPES.discover} capStates={capStates} />
          <TierBlock title="Cases" rows={SCOPES.cases} capStates={capStates} />
          <TierBlock title="Quarantine, correlation rules and data protection" rows={SCOPES.falcon011} capStates={capStates} />
          <TierBlock title="Threat intelligence and hunting" rows={SCOPES.intel} capStates={capStates} />
          <TierBlock
            title="Identity protection, if you have it"
            rows={SCOPES.identity}
            capStates={capStates}
          />
          <TierBlock
            title="AI agent activity (AIDR)"
            rows={SCOPES.aidr}
            capStates={capStates}
          />
          <TierBlock
            title="Cloud and SaaS security, optional, used only in chat"
            rows={SCOPES.cloud}
            capStates={capStates}
          />
          <TierBlock title="Optional" rows={SCOPES.optional} capStates={capStates} />

          <p className="text-xs text-neutral-500">
            Scope names vary a little between Falcon editions. If one doesn&apos;t match your list, pick the closest.
          </p>
        </div>
      )}
    </div>
  );
}
