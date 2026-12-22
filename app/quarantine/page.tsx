"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { NeedsAccess, Notice, SkeletonRows, StatTile } from "@/components/ui";
import AgentReport from "@/components/AgentReport";
import { buildPrimerHref } from "@/components/primerHandoff";

type HostCluster = { hostname: string; count: number; hashes: string[] };
type HashCluster = { sha256: string; count: number; hosts: string[] };
type QRecord = {
  id?: string;
  sha256?: string;
  hostname?: string;
  state?: string;
  dateUpdated?: string;
  paths: string[];
};
type Summary = {
  total: number;
  byState: { quarantined: number; released: number; other: number };
  hostCount: number;
  hashCount: number;
  repeatHosts: HostCluster[];
  spreadHashes: HashCluster[];
  records: QRecord[];
};
type GetResponse = {
  ok: boolean;
  scope_pending?: boolean;
  note?: string;
  error?: string;
  summary?: Summary;
};

function shortHash(h?: string): string {
  if (!h) return "—";
  return h.length > 16 ? `${h.slice(0, 12)}…` : h;
}

export default function QuarantinePage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<GetResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/quarantine", { cache: "no-store" });
      setData((await r.json()) as GetResponse);
    } catch {
      setData({ ok: false, error: "Couldn't load quarantine data. Refresh to try again." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Primer hand-off: the gated release/delete happens in chat, not here.
  const releaseHref = (r: QRecord) =>
    buildPrimerHref(
      `Release the quarantined file \`${r.sha256 ?? "?"}\` on host \`${r.hostname ?? "?"}\`` +
        (r.id ? ` (quarantine id \`${r.id}\`)` : "") +
        " — it has been confirmed a false positive.",
    );
  const deleteHref = (r: QRecord) =>
    buildPrimerHref(
      `Permanently delete the quarantined file \`${r.sha256 ?? "?"}\` on host \`${r.hostname ?? "?"}\`` +
        (r.id ? ` (quarantine id \`${r.id}\`)` : "") +
        " — it has been confirmed malicious.",
    );

  const summary = data?.summary;
  const scopePending = data?.ok && data?.scope_pending;

  return (
    <AppShell title="Quarantine">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <PageHero eyebrow="Quarantined files" title="Files Falcon is holding, to release or delete." />

          {loading && <SkeletonRows rows={4} />}

          {!loading && scopePending && <NeedsAccess what="Quarantine" />}

          {!loading && data && !data.ok && <Notice tone="error">{data.error ?? "Something went wrong."}</Notice>}

          {!loading && summary && (
            <>
              {/* Deterministic summary */}
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatTile label="Total" value={summary.total} />
                <StatTile label="Quarantined" value={summary.byState.quarantined} tone="warn" />
                <StatTile label="Released" value={summary.byState.released} tone="good" />
                <StatTile label="Hosts" value={summary.hostCount} />
                <StatTile label="Distinct files" value={summary.hashCount} />
              </section>

              {summary.total === 0 ? (
                <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-4 py-6 text-center text-sm text-neutral-500">
                  Nothing is in quarantine on this tenant right now.
                </div>
              ) : (
                <>
                  <AgentReport
                    title="Quarantine review"
                    description="What to release, what to delete, and why."
                    action="Write review"
                    endpoint="/api/quarantine"
                    webhookTitle="Quarantine review"
                    webhookSource="quarantine"
                  />

                  {/* Record table with gated-write hand-off */}
                  <section className="overflow-hidden rounded-xl border border-neutral-800">
                    <div className="border-b border-neutral-800 px-4 py-3 text-[15px] font-semibold text-neutral-50">
                      Quarantined files
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                            <th className="px-4 py-2 font-medium">Host</th>
                            <th className="px-4 py-2 font-medium">File (sha256)</th>
                            <th className="px-4 py-2 font-medium">State</th>
                            <th className="px-4 py-2 font-medium">Updated</th>
                            <th className="px-4 py-2 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.records.slice(0, 100).map((r, i) => (
                            <tr key={r.id ?? i} className="border-b border-neutral-800 last:border-0">
                              <td className="px-4 py-2 text-neutral-200">{r.hostname ?? "—"}</td>
                              <td className="px-4 py-2 font-mono text-xs text-neutral-400" title={r.sha256}>
                                {shortHash(r.sha256)}
                              </td>
                              <td className="px-4 py-2">
                                <span className="text-xs text-neutral-300">{r.state ?? "—"}</span>
                              </td>
                              <td className="px-4 py-2 text-xs text-neutral-500">
                                {r.dateUpdated ? r.dateUpdated.slice(0, 10) : "—"}
                              </td>
                              <td className="px-4 py-2">
                                <div className="flex justify-end gap-1">
                                  <a
                                    href={releaseHref(r)}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-900/60 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-950/40"
                                  >
                                    Release <ArrowUpRight className="h-3 w-3" />
                                  </a>
                                  <a
                                    href={deleteHref(r)}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-900/60 px-2 py-1 text-xs text-rose-300 hover:bg-rose-950/40"
                                  >
                                    Delete <ArrowUpRight className="h-3 w-3" />
                                  </a>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {summary.records.length > 100 && (
                      <div className="border-t border-neutral-800 px-4 py-2 text-xs text-neutral-500">
                        Showing 100 of {summary.records.length}. Use the assessment for prioritized actions.
                      </div>
                    )}
                  </section>

                  <p className="flex items-center gap-1.5 text-xs text-neutral-600">
                    <ShieldAlert className="h-3.5 w-3.5" /> Release and delete open in chat for review
                    before anything is applied.
                  </p>
                </>
              )}
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}
