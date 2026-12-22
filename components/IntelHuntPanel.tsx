"use client";

import { EmptyRow, Notice, Section, SkeletonRows, smallButton } from "@/components/ui";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, MessageSquare } from "lucide-react";
import type { IntelHuntMatch } from "@/lib/intel/hunt";
import { buildPrimerHref } from "@/components/primerHandoff";

type Meta = {
  intel_window_days: number;
  detections_window_days: number;
  indicators_pulled: number;
  detections_pulled: number;
  iocs_pulled: number;
  active_in_tenant: number;
  covered_by_intel: number;
  watchlist_only: number;
};

type Payload =
  | { ok: true; matches: IntelHuntMatch[]; meta: Meta }
  | { ok: false; error: string };

const VERDICT_LABEL: Record<IntelHuntMatch["verdict"], string> = {
  active_in_tenant: "active in tenant",
  covered_by_intel: "covered by intel",
  watchlist_only: "watchlist only",
};

const VERDICT_TONE: Record<IntelHuntMatch["verdict"], string> = {
  active_in_tenant: "border-red-800 bg-red-950/50 text-red-200",
  covered_by_intel: "border-teal-800 bg-teal-950/40 text-teal-200",
  watchlist_only: "border-neutral-700 bg-neutral-900 text-neutral-300",
};

function huntPrimer(m: IntelHuntMatch): string {
  if (m.verdict === "active_in_tenant") {
    return [
      `Investigate the active intel hit on indicator \`${m.indicator}\` (${m.indicator_type}).`,
      `${m.detection_hits} fires across hosts: ${m.detection_hosts.join(", ")}.`,
      m.actors.length > 0 ? `Actors: ${m.actors.join(", ")}.` : "",
      m.malware_families.length > 0 ? `Families: ${m.malware_families.join(", ")}.` : "",
      `Sample composite_ids: ["${m.detection_sample_ids.join('", "')}"].`,
    ]
      .filter(Boolean)
      .join(" ");
  }
  return [
    `Look up indicator \`${m.indicator}\` (${m.indicator_type}) in Falcon Intel.`,
    m.actors.length > 0 ? `Actors: ${m.actors.join(", ")}.` : "",
    m.malware_families.length > 0 ? `Families: ${m.malware_families.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function MatchCard({ m }: { m: IntelHuntMatch }) {
  const router = useRouter();
  return (
    <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded border px-1.5 py-0.5 text-xs ${VERDICT_TONE[m.verdict]}`}
            >
              {VERDICT_LABEL[m.verdict]}
            </span>
            <span className="rounded border border-neutral-800 bg-neutral-900/60 px-1.5 py-0.5 text-xs text-neutral-400">
              {m.indicator_type}
            </span>
            {m.malicious_confidence && (
              <span className="text-xs text-neutral-500">
                {m.malicious_confidence}
              </span>
            )}
            {m.detection_hits > 0 && (
              <span className="rounded border border-red-900 bg-red-950/40 px-1.5 py-0.5 text-xs text-red-300">
                {m.detection_hits} det · {m.detection_hosts.length} host
                {m.detection_hosts.length === 1 ? "" : "s"}
              </span>
            )}
            {m.on_custom_ioc_list && (
              <span className="rounded border border-blue-900 bg-blue-950/40 px-1.5 py-0.5 text-xs text-blue-300">
                custom IOC
                {m.custom_ioc_action ? ` · ${m.custom_ioc_action}` : ""}
              </span>
            )}
          </div>
          <div
            className="mt-1.5 break-all font-mono text-[12px] text-neutral-100"
            title={m.indicator}
          >
            {m.indicator.length > 80
              ? `${m.indicator.slice(0, 60)}…${m.indicator.slice(-12)}`
              : m.indicator}
          </div>
          {m.detection_hosts.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {m.detection_hosts.slice(0, 6).map((h) => (
                <span
                  key={h}
                  className="rounded border border-neutral-800 bg-neutral-900/60 px-1.5 py-0.5 font-mono text-[10.5px] text-neutral-300"
                >
                  {h}
                </span>
              ))}
              {m.detection_hosts.length > 6 && (
                <span className="rounded border border-neutral-800 bg-neutral-900/40 px-1.5 py-0.5 font-mono text-[10.5px] text-neutral-500">
                  +{m.detection_hosts.length - 6} more
                </span>
              )}
            </div>
          )}
          {m.reasons.length > 0 && (
            <div className="mt-1.5 text-[11px] text-neutral-500">
              {m.reasons.join(" · ")}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() =>
              router.push(buildPrimerHref(huntPrimer(m)))
            }
            title={
              m.verdict === "active_in_tenant"
                ? "Hand to chat agent for active-hit investigation (host context, IR scoping)"
                : "Hand to chat agent for IOC enrichment (Intel context, proactive recommendation)"
            }
            className="flex h-8 items-center gap-1 rounded-md border border-neutral-800 bg-transparent px-2.5 text-xs font-medium text-neutral-200 transition hover:bg-neutral-900 hover:text-white"
          >
            <MessageSquare className="h-3 w-3" strokeWidth={1.75} />
            {m.verdict === "active_in_tenant" ? "Investigate" : "Enrich"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function IntelHuntPanel() {
  const [matches, setMatches] = useState<IntelHuntMatch[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWatchlist, setShowWatchlist] = useState(false);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/intel/hunt", { cache: "no-store" });
      const j = (await r.json()) as Payload;
      if (!j.ok) throw new Error(j.error);
      setMatches(j.matches);
      setMeta(j.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  // Hide watchlist+covered-by-intel by default unless toggled — they're
  // long-tail awareness, not action items. Active-in-tenant always shows.
  const visible = matches
    ? showWatchlist
      ? matches
      : matches.filter((m) => m.verdict === "active_in_tenant")
    : null;

  const other = meta ? meta.covered_by_intel + meta.watchlist_only : 0;

  return (
    <Section
      title="Seen in your tenant this week"
      count={meta?.active_in_tenant}
      hint="Falcon's latest threat indicators, checked against your last 30 days of detections and custom indicators."
      right={
        <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh" className={smallButton}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      }
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !visible ? (
        <SkeletonRows rows={2} />
      ) : visible.length === 0 ? (
        <EmptyRow>None of this week&apos;s indicators showed up in your tenant.</EmptyRow>
      ) : (
        <div className="space-y-2.5">
          {visible.map((m) => (
            <MatchCard key={`${m.indicator_type}:${m.indicator}`} m={m} />
          ))}
        </div>
      )}
      {other > 0 && (
        <button type="button" onClick={() => setShowWatchlist((s) => !s)} className="mt-2.5 text-sm text-neutral-400 hover:text-neutral-100">
          {showWatchlist ? "Hide the ones not seen here" : `Show ${other} not seen here`}
        </button>
      )}
    </Section>
  );
}
