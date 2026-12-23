"use client";

import HostLink, { OpenHost } from "./HostLink";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MessageSquare, ShieldPlus } from "lucide-react";
import { EmptyRow, SeverityBadge, severityName, smallButton } from "./ui";
import { buildPrimerHref } from "./primerHandoff";
import { Look } from "./Look";
import ProcessTree from "./ProcessTree";

type Device = {
  device_id?: string;
  hostname?: string;
  platform_name?: string;
  os_version?: string;
};

export type Detection = {
  composite_id?: string;
  id?: string;
  pivot_pid?: number;
  // Falcon graph id (matches ProcessRollup2 TargetProcessId) — needed
  // by extras_host_process_tree. Dashboards bypass the projection
  // layer, so we accept either the projected `pivot_pid` or the raw
  // `process_id` field directly.
  process_id?: string | number;
  // OS pid for human display only — what Task Manager / RTR shows.
  local_process_id?: string | number;
  created_timestamp?: string;
  updated_timestamp?: string;
  severity?: number;
  severity_name?: string;
  status?: string;
  display_name?: string;
  name?: string;
  description?: string;
  pattern_disposition_description?: string;
  tactic?: string;
  technique?: string;
  technique_id?: string;
  tactic_id?: string;
  cmdline?: string;
  filename?: string;
  filepath?: string;
  sha256?: string;
  md5?: string;
  user_name?: string;
  scenario?: string;
  objective?: string;
  product?: string;
  platform?: string;
  global_prevalence?: string;
  local_prevalence?: string;
  device?: Device;
  falcon_host_link?: string;
  // Falcon-native adversary attribution. `adversary_ids` is on the raw
  // detection record (Falcon's own correlation graph — same source the
  // Console uses for "FANCY BEAR" / "WIZARD SPIDER" labels). `adversary`
  // is the resolved chip — populated by routes that batch-resolve names
  // via falcon_search_actors. Rows without correlation simply leave both
  // unset.
  has_adversary?: boolean;
  adversary_ids?: string[];
  adversary?: { id: string; name?: string };
};

const STATUS_LABEL: Record<string, string> = {
  new: "New",
  in_progress: "In progress",
  true_positive: "True positive",
  false_positive: "False positive",
  ignored: "Ignored",
  closed: "Closed",
  reopened: "Reopened",
};

// Falcon-native adversary chip — see QueueTable's AdversaryChip for the
// rationale. Set on rows where Falcon's correlation engine tagged the
// detection's adversary_ids and the route resolved one to a canonical
// actor name. Click stops row-toggle propagation and hands off to chat.
function AdversaryChip({
  adversary,
}: {
  adversary: NonNullable<Detection["adversary"]>;
}) {
  const primer = `Tell me about adversary \`${adversary.name ?? adversary.id}\` (Falcon ID ${adversary.id}). What detections in this tenant are attributed to them, on which hosts, and what's their typical playbook? Use falcon_get_intel_actors for the full profile.`;
  return (
    <Link
      href={buildPrimerHref(primer)}
      onClick={(e) => e.stopPropagation()}
      title={`Falcon-native attribution: ${adversary.name ?? adversary.id}. Click to ask about this adversary's tenant activity.`}
      className="ml-2 inline-flex items-center rounded-md bg-neutral-800 px-1.5 py-0.5 align-middle text-xs font-normal text-neutral-200 hover:bg-neutral-700"
    >
      {adversary.name ?? `adv ${adversary.id}`}
    </Link>
  );
}

// Decision-doc primer for chat — mirrors /queue's Triage idiom so the
// chat system prompt hits its triage flow consistently regardless of
// whether the operator started from /queue or /detections. Falcon Host
// Link goes in as a markdown link when present; no other boilerplate.
// The chat system prompt at app/api/chat/route.ts owns decision-doc
// structure + verdict-tagging contracts — don't inline any of that here.
function triagePrimer(d: Detection): string {
  const host = d.device?.hostname;
  const detName = d.display_name ?? d.name ?? "this detection";
  const link = d.falcon_host_link;
  const detRef = link ? `[${detName}](${link})` : `**${detName}**`;
  const tac =
    d.tactic || d.technique
      ? ` (${[d.tactic, d.technique].filter(Boolean).join(" / ")})`
      : "";
  return `Triage detection ${detRef}${host ? ` on host \`${host}\`` : ""}${tac}.`;
}

function severityLabel(d: Detection): string {
  return d.severity_name ?? severityName(d.severity);
}

function formatTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // Fixed zone, so the server and the browser print the same text.
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
}

export default function DetectionsTable({ items }: { items: Detection[] }) {
  if (items.length === 0) return <EmptyRow>No detections yet.</EmptyRow>;

  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-800">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="text-[13px] text-neutral-400">
          <tr>
            <th className="px-4 py-2.5 font-medium">Severity</th>
            <th className="px-4 py-2.5 font-medium">Detection</th>
            <th className="px-4 py-2.5 font-medium">Host</th>
            <th className="px-4 py-2.5 font-medium">Status</th>
            <th className="px-4 py-2.5 font-medium">Time (UTC)</th>
            <th className="px-4 py-2.5">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((d, i) => (
            <Row key={d.composite_id ?? d.id ?? i} d={d} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ d }: { d: Detection }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <tr
        className="cursor-pointer border-t border-neutral-800 transition-colors hover:bg-neutral-900/50 focus-visible:bg-neutral-900/50"
        onClick={() => setOpen((o) => !o)}
        tabIndex={0}
        aria-expanded={open}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
      >
        <td className="px-4 py-3">
          <SeverityBadge name={severityLabel(d)} />
        </td>
        <td className="px-4 py-3">
          <div className="font-medium text-neutral-50">
            {d.display_name ?? d.name ?? "Unnamed detection"}
            {d.adversary && <AdversaryChip adversary={d.adversary} />}
          </div>
          {(d.tactic || d.technique) && (
            <div className="mt-0.5 text-[13px] text-neutral-500">{[d.tactic, d.technique].filter(Boolean).join(" · ")}</div>
          )}
        </td>
        <td className="px-4 py-3 text-neutral-300">
          {d.device?.hostname ? <HostLink host={d.device.hostname} aid={d.device.device_id} onClick={(e) => e.stopPropagation()} /> : "—"}
        </td>
        <td className="px-4 py-3 text-neutral-400">{d.status ? (STATUS_LABEL[d.status] ?? d.status) : "—"}</td>
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-neutral-400">{formatTime(d.created_timestamp)}</td>
        <td className="px-4 py-3 text-right">
          <Link href={buildPrimerHref(triagePrimer(d))} onClick={(e) => e.stopPropagation()} className={smallButton}>
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
            Triage
          </Link>
        </td>
      </tr>
      {open && (
        <tr className="bg-neutral-900/30">
          <td colSpan={6} className="px-4 py-4">
            <DetailPanel d={d} />
          </td>
        </tr>
      )}
    </>
  );
}

function DetailPanel({ d }: { d: Detection }) {
  return (
    <div className="space-y-3">
      {d.description && (
        <div>
          <div className="mb-1 text-xs text-neutral-500">
            Description
          </div>
          <div className="text-sm text-neutral-200">{d.description}</div>
        </div>
      )}

      <div className="grid gap-3 text-sm md:grid-cols-2">
        <Field
          label="Device"
          value={`${d.device?.hostname ?? "—"} (${d.platform ?? d.device?.platform_name ?? "?"} · ${d.device?.os_version ?? "?"})`}
        />
        {d.user_name && <Field label="User" value={<Look kind="account" value={d.user_name} />} />}
        {d.scenario && <Field label="Scenario" value={d.scenario} />}
        {d.objective && <Field label="Objective" value={d.objective} />}
        {d.pattern_disposition_description && (
          <Field label="Disposition" value={d.pattern_disposition_description} />
        )}
        {d.product && <Field label="Product" value={d.product} />}
        {(d.global_prevalence || d.local_prevalence) && (
          <Field
            label="Prevalence"
            value={`global ${d.global_prevalence ?? "?"} · local ${d.local_prevalence ?? "?"}`}
          />
        )}
      </div>

      {d.filepath && (
        <Field label="File" value={d.filepath} mono />
      )}
      {d.cmdline && (
        <div>
          <div className="mb-1 text-xs text-neutral-500">
            Command line
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-neutral-900 px-3 py-2 font-mono text-xs text-amber-200">
            {d.cmdline}
          </pre>
        </div>
      )}

      {(d.sha256 || d.md5) && (
        <div className="grid gap-3 text-sm font-mono md:grid-cols-2">
          {d.sha256 && <Field label="SHA-256" value={<Look kind="file" value={d.sha256} label={d.filename}>{d.sha256}</Look>} mono />}
          {d.md5 && <Field label="MD5" value={d.md5} mono />}
        </div>
      )}

      {d.device?.device_id && d.created_timestamp && (
        <ProcessTree
          deviceId={d.device.device_id}
          pivotPid={
            d.pivot_pid ??
            (typeof d.process_id === "string" && /^\d+$/.test(d.process_id)
              ? Number(d.process_id)
              : typeof d.process_id === "number"
                ? d.process_id
                : undefined)
          }
          pivotImage={d.filename}
          pivotTsIso={d.created_timestamp}
          enabled={true}
        />
      )}

      <DetectionActions d={d} />

      {d.falcon_host_link && (
        <div>
          <a
            href={d.falcon_host_link}
            target="_blank"
            rel="noreferrer"
            className={smallButton}
          >
            Open in Falcon
            <ArrowUpRight className="h-3 w-3" strokeWidth={2} />
          </a>
        </div>
      )}

      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-neutral-500 hover:text-neutral-300">
          Raw data
        </summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-neutral-900 px-3 py-2 font-mono text-xs text-neutral-400">
          {JSON.stringify(d, null, 2)}
        </pre>
      </details>
    </div>
  );
}

function DetectionActions({ d }: { d: Detection }) {
  const hostname = d.device?.hostname;
  const detName = d.display_name ?? d.name ?? "this detection";
  const ref = d.composite_id ?? d.id ?? "(unknown id)";

  const iocHash = d.sha256 ?? d.md5;
  const iocType = d.sha256 ? "sha256" : d.md5 ? "md5" : null;
  const iocPrimer = iocHash
    ? `Triage hash \`${iocHash}\` (type ${iocType}) from detection ${ref}${hostname ? ` on host \`${hostname}\`` : ""}: ${detName}.`
    : null;

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <Link
        href={buildPrimerHref(triagePrimer(d))}
        className={smallButton}
      >
        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
        Triage
      </Link>
      <OpenHost host={hostname} aid={d.device?.device_id} />
      {iocPrimer && (
        <Link
          href={buildPrimerHref(iocPrimer)}
          title={`Checks whether ${iocType} ${iocHash!.slice(0, 12)}… is already known to Falcon Intel or already on your custom IOC list. Only proposes adding it if both miss; you'll still confirm before any write runs.`}
          className={smallButton}
        >
          <ShieldPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
          Check file hash
        </Link>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  mono,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="text-xs text-neutral-500">{label}</div>
      <div
        className={`text-neutral-200 ${mono ? "font-mono break-all text-sm" : "text-sm"}`}
      >
        {value}
      </div>
    </div>
  );
}
