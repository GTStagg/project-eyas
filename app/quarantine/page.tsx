"use client";

import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { EmptyRow, NeedsAccess, Notice, SkeletonRows, StatTile, smallButton } from "@/components/ui";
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
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile label="Held now" value={summary.byState.quarantined} />
                <StatTile label="Released" value={summary.byState.released} />
                <StatTile label="Hosts" value={summary.hostCount} />
                <StatTile label="Different files" value={summary.hashCount} />
              </section>

              {summary.total === 0 ? (
                <EmptyRow>Nothing is in quarantine.</EmptyRow>
              ) : (
                <>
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
                                <span className="capitalize text-neutral-300">{r.state ?? "—"}</span>
                              </td>
                              <td className="px-4 py-2 text-neutral-400">
                                {r.dateUpdated ? r.dateUpdated.slice(0, 10) : "—"}
                              </td>
                              <td className="px-4 py-2">
                                <div className="flex justify-end gap-1">
                                  <a
                                    href={releaseHref(r)}
                                    title="Opens in chat. Nothing changes until you approve it." className={smallButton}
                                  >
                                    Release
                                  </a>
                                  <a
                                    href={deleteHref(r)}
                                    title="Opens in chat. Nothing changes until you approve it." className={smallButton}
                                  >
                                    Delete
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
                        Showing 100 of {summary.records.length}.
                      </div>
                    )}
                  </section>

                  <AgentReport
                    title="Quarantine review"
                    description="What to release, what to delete, and why."
                    action="Write review"
                    endpoint="/api/quarantine"
                    webhookTitle="Quarantine review"
                    webhookSource="quarantine"
                  />
                </>
              )}
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}
