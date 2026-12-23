"use client";

import HostLink, { OpenHost } from "./HostLink";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import { ChevronRight, MessageSquare } from "lucide-react";
import type { QueueRow } from "@/lib/queue/rank";
import { buildPrimerHref } from "./primerHandoff";
import { endpointIrEligibility, identityIrEligibility, IrChip } from "./irEligibility";
import { useToast } from "./ToastProvider";
import { useKept } from "./kept";
import { EmptyRow, Section, SeverityBadge, quietButton, severityName, smallButton } from "./ui";

/** Opens the hand-off in chat and marks its new detections as in progress in
 *  Falcon, so two people don't pick up the same ones. Chat doesn't wait for
 *  that, and a message says whether Falcon took it. One call covers them all. */
function useHandoff(rows: QueueRow[]): (primer: string) => void {
  const router = useRouter();
  const toast = useToast();
  return useCallback(
    (primer: string) => {
      const ids = rows.filter((r) => r.status !== "in_progress").flatMap((r) => (r.composite_id ? [r.composite_id] : []));
      router.push(buildPrimerHref(primer));
      if (ids.length === 0) return;
      const what = ids.length === 1 ? "1 detection" : `${ids.length} detections`;
      fetch("/api/queue/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ composite_ids: ids }),
      })
        .then((r) => r.json())
        .then((j: { ok?: boolean }) => {
          if (!j.ok) throw new Error();
          toast(`Marked ${what} as in progress in Falcon.`);
        })
        .catch(() => toast(`Falcon didn't mark ${what} as in progress. You can carry on.`, { kind: "warn" }));
    },
    [rows, router, toast],
  );
}

// Cross-module identity-overlap chip. Renders only when the correlation
// resolved a user. Two visual modes:
//   - red, when the user has open IDP detections in the last 14d (the
//     signature cross-module priority signal — endpoint AND identity hot)
//   - neutral, when the user is just IDP-known (risk score visible)
// Severity-of-risk-score is shown as the suffix; HIGH/CRITICAL bumps to red
// even without a current IDP detection.
function IdentityOverlapChip({
  overlap,
}: {
  overlap: NonNullable<QueueRow["identity_overlap"]>;
}) {
  const sev = (overlap.risk_score_severity ?? "").toUpperCase();
  const hot =
    overlap.idp_detection_count > 0 || sev === "HIGH" || sev === "CRITICAL";
  const parts = [
    overlap.last_login_user ?? "User known",
    sev ? `${sev.toLowerCase()} identity risk` : null,
    overlap.idp_detection_count > 0
      ? `${overlap.idp_detection_count} identity detection${overlap.idp_detection_count === 1 ? "" : "s"}`
      : null,
  ].filter(Boolean);
  return (
    <span
      className={`rounded-md px-1.5 py-0.5 text-xs ${hot ? "bg-red-950/60 text-red-200" : "bg-neutral-800 text-neutral-300"}`}
      title={`Last signed-in user on this host${overlap.primary_display_name ? `: ${overlap.primary_display_name}` : ""}`}
    >
      {parts.join(" · ")}
    </span>
  );
}

// Falcon-native adversary chip. Set on rows where Falcon's correlation
// engine tagged the detection with one or more `adversary_ids` and the
// route resolved one to a canonical actor name (FANCY BEAR, WIZARD
// SPIDER, etc.). Click hands off to chat with a primer.
function AdversaryChip({
  adversary,
}: {
  adversary: NonNullable<QueueRow["adversary"]>;
}) {
  const primer = `Tell me about adversary \`${adversary.name ?? adversary.id}\` (Falcon ID ${adversary.id}). What detections in this tenant are attributed to them, on which hosts, and what's their typical playbook? Use falcon_get_intel_actors for the full profile.`;
  return (
    <Link
      href={buildPrimerHref(primer)}
      onClick={(e) => e.stopPropagation()}
      title={`Falcon-native attribution: ${adversary.name ?? adversary.id}. Click to ask about this adversary's tenant activity.`}
      className="rounded-md bg-neutral-800 px-1.5 py-0.5 text-xs text-neutral-200 hover:bg-neutral-700"
    >
      {adversary.name ?? `adv ${adversary.id}`}
    </Link>
  );
}

function relativeAge(hours: number): string {
  if (hours < 1) return `${Math.floor(hours * 60)}m`;
  if (hours < 48) return `${Math.floor(hours)}h`;
  return `${Math.floor(hours / 24)}d`;
}

// Host-level triage primer: triage every endpoint detection on a given host
// in one pass. Used when the top bucket groups multiple detections under the
// same AID. Carries the same identity-overlap context the per-row primer
// would inject (we already have it pre-computed on the lead row).
function hostTriagePrimer(rows: QueueRow[]): string {
  const lead = rows[0];
  const host = lead.device?.hostname ?? "(unknown host)";
  const aid = lead.device?.device_id;
  const aidSuffix = aid ? ` (AID \`${aid}\`)` : "";
  const lines = rows
    .map((r) => {
      const name = r.display_name ?? r.name ?? "(unnamed)";
      const sev = severityName(r.severity);
      const tac = [r.tactic, r.technique].filter(Boolean).join(" / ") || "—";
      const age = relativeAge(r.age_hours);
      return `- ${name} · ${sev} · ${tac} · ${age} ago`;
    })
    .join("\n");
  const idCtx = (() => {
    const ov = lead.identity_overlap;
    if (!ov || !ov.identity_resolved) return "";
    const user = ov.last_login_user ?? "(unknown user)";
    const sev = (ov.risk_score_severity ?? "").toLowerCase() || "n/a";
    const idpCount = ov.idp_detection_count;
    const hot =
      idpCount > 0 || sev === "high" || sev === "critical";
    return hot
      ? ` This host's last-logged-in user \`${user}\` is **identity-hot** (IDP risk: ${sev}, ${idpCount} open IDP detection${idpCount === 1 ? "" : "s"} in 14d). Treat as a cross-module priority.`
      : ` This host's last-logged-in user \`${user}\` has IDP risk score ${sev}.`;
  })();
  return [
    `Triage ${rows.length} open detections on host \`${host}\`${aidSuffix}:`,
    lines,
    idCtx ? idCtx.trimStart() : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function triagePrimer(r: QueueRow): string {
  const host = r.device?.hostname;
  const detName = r.display_name ?? r.name ?? "this detection";
  const falconLink = r.falcon_host_link;
  const detRef = falconLink ? `[${detName}](${falconLink})` : `**${detName}**`;
  const tac = r.tactic || r.technique
    ? ` (${[r.tactic, r.technique].filter(Boolean).join(" / ")})`
    : "";

  if (r.source === "idp") {
    // IDP triage primer — agent should pull entity context from
    // falcon_search_risky_identities + cross-reference recent IDP detections
    // for this user, not run the host-centric flow.
    const user = r.idp_source_account ?? r.idp_user_name ?? r.user_name ?? "?";
    return `Triage IDP detection ${detRef} for user \`${user}\`${host ? ` on endpoint \`${host}\`` : ""}${tac}.`;
  }

  // Identity overlay (when correlation pre-computed it server-side): inject
  // the cross-module context inline so the agent doesn't have to rediscover.
  const idCtx = (() => {
    const ov = r.identity_overlap;
    if (!ov || !ov.identity_resolved) return "";
    const user = ov.last_login_user ?? "(unknown user)";
    const sev = (ov.risk_score_severity ?? "").toLowerCase() || "n/a";
    const idpCount = ov.idp_detection_count;
    const hot = idpCount > 0 || sev === "high" || sev === "critical";
    const headline = hot
      ? `This host's last-logged-in user \`${user}\` is **identity-hot** (IDP risk: ${sev}, ${idpCount} open IDP detection${idpCount === 1 ? "" : "s"} in 14d). Treat as a cross-module priority.`
      : `This host's last-logged-in user \`${user}\` has IDP risk score ${sev}.`;
    return ` ${headline}`;
  })();

  return `Triage detection ${detRef}${host ? ` on host \`${host}\`` : ""}${tac}.${idCtx}`;
}

// IR eligibility for a queue row. Endpoint rows now carry the SAME platform
// check as /hosts (a Linux host no longer gets a live IR chip here); identity
// rows key on the resolved samAccountName. Returns null for sources that have
// no IR surface at all, so no chip is rendered for them.
function rowIrEligibility(r: QueueRow, irEnabled: boolean) {
  if (r.source === "epp") {
    return endpointIrEligibility(
      {
        device_id: r.device?.device_id,
        hostname: r.device?.hostname,
        platform_name: r.platform ?? r.device?.platform_name,
        // Queue projections don't carry rtr_state; the platform gate plus the
        // workflow's own RTR check cover it.
      },
      irEnabled,
    );
  }
  if (r.source === "idp") {
    // Prefer source_account_name (closest to samAccountName), fall back to
    // user_name. The detection's source_endpoint_host_name is context, not the
    // pivot.
    const sam =
      r.idp_user_name ?? r.user_name ?? extractSamFromAccount(r.idp_source_account);
    return identityIrEligibility(sam, irEnabled);
  }
  return null;
}

// idp_source_account is "DOMAIN\sam" format from the identity detection rows;
// strip the domain to get the bare samAccountName.
function extractSamFromAccount(acct?: string): string | undefined {
  if (!acct) return undefined;
  const idx = acct.lastIndexOf("\\");
  return idx >= 0 ? acct.slice(idx + 1) : acct;
}

// One renderable item in a bucket. Endpoint detections that share an AID
// collapse into a "host" group (single host card with N stacked detections);
// identity rows and singleton-host endpoint rows pass through as "single".
type QueueItem =
  | { kind: "host"; aid: string; rows: QueueRow[] }
  | { kind: "single"; row: QueueRow };

// Group endpoint rows by AID; preserve input ordering (the deterministic
// ranker already sorted by score desc). A host's group score is the lead
// row's score (already the highest in the group due to ordering).
function groupByHost(rows: QueueRow[]): QueueItem[] {
  const out: QueueItem[] = [];
  const groupIndex = new Map<string, number>();
  for (const r of rows) {
    const aid =
      r.source === "epp" ? r.device?.device_id ?? null : null;
    if (!aid) {
      out.push({ kind: "single", row: r });
      continue;
    }
    const idx = groupIndex.get(aid);
    if (idx === undefined) {
      groupIndex.set(aid, out.length);
      out.push({ kind: "host", aid, rows: [r] });
    } else {
      const existing = out[idx];
      if (existing.kind === "host") existing.rows.push(r);
    }
  }
  // Collapse single-detection host groups back to flat rows — no point in a
  // host card containing one detection.
  return out.map((it) =>
    it.kind === "host" && it.rows.length === 1
      ? { kind: "single" as const, row: it.rows[0] }
      : it,
  );
}

const FIRST = 10;

export default function QueueTable({
  rows,
  irEnabled,
  children,
}: {
  rows: QueueRow[];
  irEnabled: boolean;
  /** Shown after the most urgent rows. */
  children?: React.ReactNode;
}) {
  const top = groupByHost(rows.filter((r) => r.bucket === "top"));
  const active = groupByHost(rows.filter((r) => r.bucket === "active"));
  const stale = groupByHost(rows.filter((r) => r.bucket === "stale"));

  return (
    <div className="space-y-8">
      <Bucket title="Work these first" items={top} irEnabled={irEnabled} emptyText="Nothing urgent right now." />
      {children}
      <Bucket title="Next up" items={active} irEnabled={irEnabled} emptyText="Nothing else from the last 7 days." />
      {stale.length > 0 && <Bucket title="Open for more than a week" items={stale} irEnabled={irEnabled} emptyText="" folded />}
    </div>
  );
}

const countRows = (items: QueueItem[]) => items.reduce((n, it) => n + (it.kind === "host" ? it.rows.length : 1), 0);

function Bucket({
  title,
  items,
  irEnabled,
  emptyText,
  folded = false,
}: {
  title: string;
  items: QueueItem[];
  irEnabled: boolean;
  emptyText: string;
  folded?: boolean;
}) {
  const [open, setOpen] = useKept(`queue:open:${title}`, () => !folded);
  const [all, setAll] = useKept(`queue:all:${title}`, () => false);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <Section
      title={title}
      count={countRows(items)}
      right={
        folded && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={smallButton}>
            {open ? "Hide" : "Show"}
          </button>
        )
      }
    >
      {open &&
        (items.length === 0 ? (
          <EmptyRow>{emptyText}</EmptyRow>
        ) : (
          <>
            <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
              {shown.map((item, i) =>
                item.kind === "host" ? (
                  <HostGroup key={`host:${item.aid}`} rows={item.rows} irEnabled={irEnabled} />
                ) : (
                  <Row key={item.row.composite_id ?? item.row.id ?? i} r={item.row} irEnabled={irEnabled} />
                ),
              )}
            </ul>
            {items.length > FIRST && !all && (
              <button type="button" onClick={() => setAll(true)} className={`${quietButton} mt-2.5 w-full`}>
                Show all {countRows(items)}
              </button>
            )}
          </>
        ))}
    </Section>
  );
}

function IsolatedBadge({ children = "Isolated" }: { children?: React.ReactNode }) {
  return <span className="rounded-md bg-teal-950/70 px-1.5 py-0.5 text-xs text-teal-200">{children}</span>;
}

// Several detections on one host: the host is the heading, its actions work on
// all of them, and the list opens underneath.
function HostGroup({ rows, irEnabled }: { rows: QueueRow[]; irEnabled: boolean }) {
  const lead = rows[0];
  const [open, setOpen] = useKept(`queue:host:${lead.device?.device_id ?? lead.composite_id}`, () => false);
  const total = Math.max(lead.host_open ?? 0, rows.length);
  const host = lead.device?.hostname ?? "Unknown host";
  const newest = Math.min(...rows.map((r) => r.age_hours));
  const isolated = rows.filter((r) => r.contained).length;
  const irEligibility = rowIrEligibility(lead, irEnabled);
  const names = [...new Set(rows.map((r) => r.display_name ?? r.name).filter(Boolean))];

  const handoff = useHandoff(rows);

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge name={severityName(Math.max(...rows.map((r) => r.severity ?? 0)))} />
            <HostLink host={host} aid={lead.device?.device_id} className="truncate text-[15px] font-medium text-neutral-50" />
            {isolated > 0 && <IsolatedBadge />}
            {lead.identity_overlap?.identity_resolved && <IdentityOverlapChip overlap={lead.identity_overlap} />}
          </div>
          <p className="mt-1 truncate text-sm text-neutral-400">
            {names.slice(0, 3).join(", ")}
            {names.length > 3 && ` and ${names.length - 3} more`}
          </p>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 text-[13px] text-neutral-500 hover:text-neutral-200"
          >
            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`} strokeWidth={2} />
            {total.toLocaleString()} detections, latest {relativeAge(newest)} ago
          </button>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <OpenHost host={lead.device?.hostname} aid={lead.device?.device_id} />
          <button type="button" onClick={() => handoff(hostTriagePrimer(rows))} className={smallButton}>
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
            Triage host
          </button>
          {irEligibility && <IrChip eligibility={irEligibility} onStart={handoff} />}
        </div>
      </div>
      {open && (
        <ul className="mt-3 space-y-2 border-l border-neutral-800 pl-4">
          {rows.map((r, i) => (
            <li key={r.composite_id ?? r.id ?? i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <SeverityBadge name={severityName(r.severity)} />
              <span className="text-neutral-200">{r.display_name ?? r.name ?? "Unnamed detection"}</span>
              <span className="text-[13px] text-neutral-500">
                {[r.tactic, r.technique, `${relativeAge(r.age_hours)} ago`].filter(Boolean).join(" · ")}
              </span>
              {r.adversary && <AdversaryChip adversary={r.adversary} />}
              {(r.cmdline ?? r.filename) && (
                <code className="basis-full truncate font-mono text-xs text-neutral-500" title={r.cmdline ?? r.filename}>{r.cmdline ?? r.filename}</code>
              )}
            </li>
          ))}
          {total > rows.length && (
            <li className="text-[13px] text-neutral-500">These are the {rows.length} most severe and newest of {total.toLocaleString()}. Triage covers only these.</li>
          )}
        </ul>
      )}
    </li>
  );
}

function Row({ r, irEnabled }: { r: QueueRow; irEnabled: boolean }) {
  const host = r.device?.hostname;
  const who = r.source === "idp" ? [r.idp_source_account ?? r.idp_user_name ?? "Unknown user", host && `on ${host}`].filter(Boolean).join(" ") : (host ?? "Unknown host");
  const irEligibility = rowIrEligibility(r, irEnabled);

  const one = useMemo(() => [r], [r]);
  const handoff = useHandoff(one);

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 py-3.5">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge name={severityName(r.severity)} />
          <span className="text-[15px] font-medium text-neutral-50">{r.display_name ?? r.name ?? "Unnamed detection"}</span>
          {r.contained && <IsolatedBadge />}
          {r.status === "in_progress" && (
            <span className="rounded-md bg-neutral-800 px-1.5 py-0.5 text-xs text-neutral-300">In progress</span>
          )}
          {r.identity_overlap?.identity_resolved && <IdentityOverlapChip overlap={r.identity_overlap} />}
          {r.adversary && <AdversaryChip adversary={r.adversary} />}
        </div>
        <p className="mt-1 truncate text-sm text-neutral-400">
          {r.source === "idp" || !host ? (
            <span className="text-neutral-200">{who}</span>
          ) : (
            <HostLink host={host} aid={r.device?.device_id} className="text-neutral-200" />
          )}
          {" · "}
          {[r.tactic, r.technique, `${relativeAge(r.age_hours)} ago`].filter(Boolean).join(" · ")}
        </p>
        {(r.cmdline ?? r.filename) && (
          <p className="mt-0.5 truncate font-mono text-xs text-neutral-500" title={r.cmdline ?? r.filename}>{r.cmdline ?? r.filename}</p>
        )}
        {r.reasons.length > 0 && <p className="mt-0.5 text-[13px] text-neutral-500">{r.reasons.join(" · ")}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {r.source === "epp" && <OpenHost host={host} aid={r.device?.device_id} />}
        <button type="button" onClick={() => handoff(triagePrimer(r))} className={smallButton}>
          <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
          Triage
        </button>
        {irEligibility && (
          <IrChip eligibility={irEligibility} label={r.source === "idp" ? "Identity IR" : "IR"} onStart={handoff} />
        )}
      </div>
    </li>
  );
}
