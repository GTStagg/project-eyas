"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { NeedsAccess, Notice, SkeletonRows, StatTile } from "@/components/ui";
import AgentReport from "@/components/AgentReport";
import { buildPrimerHref } from "@/components/primerHandoff";

type Health = {
  total: number;
  byStatus: { active: number; inactive: number };
  bySeverity: { critical: number; high: number; medium: number; low: number; informational: number };
  mitre: { tactics: string[]; techniques: string[] };
  stale: { id?: string; name?: string; lastUpdated?: string; ageDays: number }[];
  inactive: { id?: string; name?: string; severity: number }[];
  rules: {
    id?: string;
    name?: string;
    status?: string;
    severity: number;
    type?: string;
    lastUpdated?: string;
  }[];
};
type GetResponse = { ok: boolean; scope_pending?: boolean; note?: string; error?: string; health?: Health };

export default function CorrelationPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<GetResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/correlation", { cache: "no-store" });
      setData((await r.json()) as GetResponse);
    } catch {
      setData({ ok: false, error: "Couldn't load correlation rules. Refresh to try again." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tuneHref = (name?: string, id?: string) =>
    buildPrimerHref(
      `Review and tune the NGSIEM correlation rule \`${name ?? id ?? "?"}\`` +
        (id ? ` (rule id \`${id}\`)` : "") +
        " — pull its current definition first, then propose an updated search filter.",
    );
  const disableHref = (name?: string, id?: string) =>
    buildPrimerHref(
      `Disable the NGSIEM correlation rule \`${name ?? id ?? "?"}\`` +
        (id ? ` (rule id \`${id}\`)` : "") +
        " — set its status to inactive.",
    );

  const health = data?.health;
  const scopePending = data?.ok && data?.scope_pending;

  return (
    <AppShell title="Correlation rules">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <PageHero eyebrow="Correlation rules" title="Which detection rules are working, stale or switched off." />

          {loading && <SkeletonRows rows={4} />}

          {!loading && scopePending && <NeedsAccess what="NGSIEM Correlation Rules" />}

          {!loading && data && !data.ok && <Notice tone="error">{data.error ?? "Something went wrong."}</Notice>}

          {!loading && health && (
            <>
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatTile label="Published" value={health.total} />
                <StatTile label="Active" value={health.byStatus.active} />
                <StatTile label="Inactive" value={health.byStatus.inactive} tone="warn" />
                <StatTile label="MITRE tactics" value={health.mitre.tactics.length} />
                <StatTile label="Stale (>180d)" value={health.stale.length} tone="bad" />
              </section>

              {health.total === 0 ? (
                <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-4 py-6 text-center text-sm text-neutral-500">
                  No published correlation rules on this tenant yet.
                </div>
              ) : (
                <>
                  <AgentReport
                    title="Rule review"
                    description="Coverage gaps, stale rules and what to tune first."
                    action="Write review"
                    endpoint="/api/correlation"
                    webhookTitle="Correlation rule health"
                    webhookSource="correlation"
                  />

                  <section className="overflow-hidden rounded-xl border border-neutral-800">
                    <div className="border-b border-neutral-800 px-4 py-3 text-[15px] font-semibold text-neutral-50">
                      Published rules
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                            <th className="px-4 py-2 font-medium">Rule</th>
                            <th className="px-4 py-2 font-medium">Status</th>
                            <th className="px-4 py-2 font-medium">Severity</th>
                            <th className="px-4 py-2 font-medium">Updated</th>
                            <th className="px-4 py-2 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {health.rules.slice(0, 100).map((r, i) => (
                            <tr key={r.id ?? i} className="border-b border-neutral-800 last:border-0">
                              <td className="px-4 py-2 text-neutral-200">{r.name ?? "—"}</td>
                              <td className="px-4 py-2">
                                <span
                                  className={`text-xs ${
                                    (r.status ?? "").toLowerCase() === "active"
                                      ? "text-emerald-300"
                                      : "text-amber-300"
                                  }`}
                                >
                                  {r.status ?? "—"}
                                </span>
                              </td>
                              <td className="px-4 py-2 text-xs text-neutral-400">{r.severity || "—"}</td>
                              <td className="px-4 py-2 text-xs text-neutral-500">
                                {r.lastUpdated ? r.lastUpdated.slice(0, 10) : "—"}
                              </td>
                              <td className="px-4 py-2">
                                <div className="flex justify-end gap-1">
                                  <a
                                    href={tuneHref(r.name, r.id)}
                                    className="inline-flex items-center gap-1 rounded-md border border-neutral-700 px-2 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
                                  >
                                    Tune <ArrowUpRight className="h-3 w-3" />
                                  </a>
                                  {(r.status ?? "").toLowerCase() === "active" && (
                                    <a
                                      href={disableHref(r.name, r.id)}
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-900/60 px-2 py-1 text-xs text-amber-300 hover:bg-amber-950/40"
                                    >
                                      Disable <ArrowUpRight className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {health.rules.length > 100 && (
                      <div className="border-t border-neutral-800 px-4 py-2 text-xs text-neutral-500">
                        Showing 100 of {health.rules.length}. Use the assessment for prioritized actions.
                      </div>
                    )}
                  </section>

                  <p className="flex items-center gap-1.5 text-xs text-neutral-600">
                    <ShieldAlert className="h-3.5 w-3.5" /> Tune and disable open in chat for review
                    before any rule change is applied.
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
