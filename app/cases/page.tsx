"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import AppShell from "@/components/AppShell";
import { buildPrimerHref } from "@/components/primerHandoff";
import PageHero from "@/components/PageHero";
import { EmptyRow, NeedsAccess, Notice, SeverityBadge, SkeletonRows, StatTile, severityName, smallButton } from "@/components/ui";

type CaseRow = {
  id: string;
  reference_id?: string;
  name: string;
  status: string;
  severity: number;
  created_timestamp?: string;
  updated_timestamp?: string;
  assigned_to_name?: string;
  description?: string;
  tags: string[];
  alert_evidence_count: number;
  event_evidence_count: number;
};

type CasesResp = {
  ok: boolean;
  scope_pending?: boolean;
  note?: string;
  error?: string;
  items?: CaseRow[];
  // Tenant-wide counts; null when Falcon didn't return one.
  summary?: Record<"total" | "open" | "unassigned" | "high_sev", number | null>;
  partial?: boolean;
};

function age(ts?: string): string {
  if (!ts) return "—";
  const d = Date.parse(ts);
  if (Number.isNaN(d)) return "—";
  const h = (Date.now() - d) / 36e5;
  if (h < 1) return "<1h";
  if (h < 24) return `${Math.floor(h)}h`;
  return `${Math.floor(h / 24)}d`;
}

// Load-bearing context only: one declarative sentence + the ids the chat
// system prompt can't derive. Decision-doc structure / tool ordering lives
// in app/api/chat/route.ts, not here.
function casePrimer(c: CaseRow): string {
  const ref = c.reference_id ?? c.id;
  return `Triage Falcon case \`${ref}\` (case id \`${c.id}\`). Load it with falcon_get_cases and proceed.`;
}

export default function CasesPage() {
  const [data, setData] = useState<CasesResp | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/cases", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled) setData(j);
      })
      .catch((err) => {
        if (!cancelled) setData({ ok: false, error: String(err) });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AppShell title="Cases">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-8">
          <PageHero eyebrow="Cases" title="Filed cases and their evidence." />

          {loading && <SkeletonRows rows={6} />}

          {!loading && data && !data.ok && (
            <Notice tone="error">
              {data.error ?? "Falcon didn't return cases. Refresh to try again, and check Status if it keeps happening."}
            </Notice>
          )}

          {!loading && data?.ok && data.scope_pending && <NeedsAccess what="Cases (Read)" />}

          {!loading && data?.ok && !data.scope_pending && data.items && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile label="Open" value={count(data.summary?.open)} />
                <StatTile label="Unassigned" value={count(data.summary?.unassigned)} tone={data.summary?.unassigned ? "warn" : undefined} />
                <StatTile label="High severity" value={count(data.summary?.high_sev)} tone={data.summary?.high_sev ? "bad" : undefined} />
                <StatTile label="All cases" value={count(data.summary?.total)} />
              </div>

              {data.items.length > 0 && (data.partial || (data.summary?.total ?? 0) > data.items.length) && (
                <p className="text-sm text-neutral-400">
                  Showing the newest {data.items.length.toLocaleString()}
                  {data.summary?.total != null && ` of ${data.summary.total.toLocaleString()}`} cases.
                  {data.partial && " Falcon was slow to return the rest, so loading stopped there."}
                </p>
              )}

              {data.items.length === 0 ? (
                <EmptyRow>No cases yet.</EmptyRow>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-neutral-800">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="text-[13px] text-neutral-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Case</th>
                        <th className="px-4 py-2.5 font-medium">Severity</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Assignee</th>
                        <th className="px-4 py-2.5 font-medium">Evidence</th>
                        <th className="px-4 py-2.5 font-medium">Age</th>
                        <th className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((c) => (
                          <tr key={c.id} className="border-t border-neutral-800">
                            <td className="max-w-[28rem] px-4 py-3">
                              <div className="truncate font-medium text-neutral-50" title={c.name}>{c.name}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-neutral-500">
                                {c.reference_id && (
                                  <span>{c.reference_id}</span>
                                )}
                                {c.tags.slice(0, 4).map((t) => (
                                  <span key={t} className="rounded-md bg-neutral-800 px-1.5 py-0.5 text-xs text-neutral-400">
                                    {t}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <SeverityBadge name={severityName(c.severity)} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span className="capitalize text-neutral-300">{c.status.replace(/_/g, " ")}</span>
                            </td>
                            <td className="px-4 py-3 text-neutral-400">
                              {c.assigned_to_name ?? <span className="text-amber-300">Nobody</span>}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-neutral-400">
                              {c.alert_evidence_count} alert{c.alert_evidence_count === 1 ? "" : "s"} · {c.event_evidence_count} event{c.event_evidence_count === 1 ? "" : "s"}
                            </td>
                            <td className="px-4 py-3 text-neutral-400">{age(c.created_timestamp)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <Link
                                href={buildPrimerHref(casePrimer(c))}
                                className={smallButton}
                              >
                                <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                                Triage
                              </Link>
                            </td>
                          </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}

const count = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString());
