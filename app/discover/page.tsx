"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import AppShell from "@/components/AppShell";
import HostLink from "@/components/HostLink";
import PageHero from "@/components/PageHero";
import { NeedsAccess, Notice, SkeletonRows, StatTile } from "@/components/ui";
import AgentReport from "@/components/AgentReport";

// Shapes mirror lib/discover/inventory.ts::DiscoverSummary.
type Asset = {
  hostname?: string;
  entityType?: string;
  platform?: string;
  osVersion?: string;
  localIp?: string;
  externalIp?: string;
  lastSeen?: string;
};
type Account = {
  accountName?: string;
  username?: string;
  accountType?: string;
  admin?: boolean;
  lastLogin?: string;
  lastLoginType?: string;
  lastLoginHost?: string;
  passwordLastSet?: string;
};
type Application = {
  name?: string;
  vendor?: string;
  version?: string;
  softwareType?: string;
  suspicious?: boolean;
  hostHostname?: string;
};
type Summary = {
  assets: {
    total: number;
    sampled: number;
    managed: number;
    unmanaged: number;
    byPlatform: Array<{ platform: string; count: number }>;
    stale: Asset[];
    unmanagedList: Asset[];
  };
  accounts: {
    total: number;
    sampled: number;
    privileged: number;
    localAdmins: Account[];
    stalePassword: Account[];
  };
  applications: {
    total: number;
    sampled: number;
    suspicious: Application[];
    byType: Array<{ type: string; count: number }>;
    topVendors: Array<{ vendor: string; count: number }>;
  };
  scopePending: boolean;
  errors: string[];
};
type GetResponse = {
  ok: boolean;
  scope_pending?: boolean;
  note?: string;
  error?: string;
  summary?: Summary;
};

function day(ts?: string): string {
  return ts ? ts.slice(0, 10) : "—";
}

export default function DiscoverPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<GetResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/discover", { cache: "no-store" });
      setData((await r.json()) as GetResponse);
    } catch {
      setData({ ok: false, error: "Couldn't load inventory. Refresh to try again." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const summary = data?.summary;
  const scopePending = data?.ok && data?.scope_pending;
  const empty =
    summary &&
    summary.assets.total === 0 &&
    summary.accounts.total === 0 &&
    summary.applications.total === 0;

  return (
    <AppShell title="Assets">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <PageHero eyebrow="Assets" title="Devices, apps and accounts, starting with what isn't covered." />

          {loading && <SkeletonRows rows={4} />}

          {!loading && scopePending && <NeedsAccess what="Falcon Discover" />}

          {!loading && data && !data.ok && <Notice tone="error">{data.error ?? "Something went wrong."}</Notice>}

          {!loading && summary && !scopePending && (
            <>
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile label="Assets" value={summary.assets.total.toLocaleString()} sub={`${summary.assets.managed.toLocaleString()} managed`} />
                <StatTile label="Without a sensor" value={summary.assets.unmanaged.toLocaleString()} tone="warn" sub="Unmanaged devices" />
                <StatTile label="Admin accounts" value={summary.accounts.privileged.toLocaleString()} tone="warn" sub={`of ${summary.accounts.total.toLocaleString()} total`} />
                <StatTile label="Suspicious apps" value={summary.applications.suspicious.length.toLocaleString()} tone={summary.applications.suspicious.length ? "bad" : undefined} sub={`of ${summary.applications.total.toLocaleString()} apps`} />
              </section>

              {empty ? (
                <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-4 py-6 text-center text-sm text-neutral-500">
                  Falcon Discover has no inventory for this tenant yet.
                </div>
              ) : (
                <>
                  <AgentReport
                    title="Asset review"
                    description="Coverage gaps, admin accounts and software worth a closer look."
                    action="Write review"
                    endpoint="/api/discover"
                    webhookTitle="Discover posture review"
                    webhookSource="discover"
                  />

                  {/* Unmanaged endpoints — coverage gap */}
                  {summary.assets.unmanagedList.length > 0 && (
                    <section className="overflow-hidden rounded-xl border border-neutral-800">
                      <div className="border-b border-neutral-800 px-4 py-3 text-[15px] font-semibold text-neutral-50">
                        Devices without a sensor
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                              <th className="px-4 py-2 font-medium">Host</th>
                              <th className="px-4 py-2 font-medium">Platform</th>
                              <th className="px-4 py-2 font-medium">IP</th>
                              <th className="px-4 py-2 font-medium">Last seen</th>
                            </tr>
                          </thead>
                          <tbody>
                            {summary.assets.unmanagedList.slice(0, 50).map((a, i) => (
                              <tr key={i} className="border-b border-neutral-800 last:border-0">
                                <td className="px-4 py-2 text-neutral-200">{a.hostname ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-400">{a.platform ?? "—"}</td>
                                <td className="px-4 py-2 font-mono text-xs text-neutral-400">{a.localIp ?? a.externalIp ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-500">{day(a.lastSeen)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Local administrator accounts */}
                  {summary.accounts.localAdmins.length > 0 && (
                    <section className="overflow-hidden rounded-xl border border-neutral-800">
                      <div className="border-b border-neutral-800 px-4 py-3 text-[15px] font-semibold text-neutral-50">
                        Local administrator accounts
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                              <th className="px-4 py-2 font-medium">Account</th>
                              <th className="px-4 py-2 font-medium">Last login</th>
                              <th className="px-4 py-2 font-medium">Type</th>
                              <th className="px-4 py-2 font-medium">On host</th>
                              <th className="px-4 py-2 font-medium">Password set</th>
                            </tr>
                          </thead>
                          <tbody>
                            {summary.accounts.localAdmins.slice(0, 50).map((a, i) => (
                              <tr key={i} className="border-b border-neutral-800 last:border-0">
                                <td className="px-4 py-2 text-neutral-200">{a.accountName ?? a.username ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-500">{day(a.lastLogin)}</td>
                                <td className="px-4 py-2 text-xs text-neutral-400">{a.lastLoginType ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-400">{a.lastLoginHost ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-500">{day(a.passwordLastSet)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Suspicious applications */}
                  {summary.applications.suspicious.length > 0 && (
                    <section className="overflow-hidden rounded-lg border border-rose-900/50 bg-neutral-950/60">
                      <div className="border-b border-rose-900/40 px-4 py-2.5 text-xs font-semibold text-rose-300">
                        Applications flagged suspicious
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                              <th className="px-4 py-2 font-medium">Application</th>
                              <th className="px-4 py-2 font-medium">Vendor</th>
                              <th className="px-4 py-2 font-medium">Version</th>
                              <th className="px-4 py-2 font-medium">On host</th>
                            </tr>
                          </thead>
                          <tbody>
                            {summary.applications.suspicious.slice(0, 50).map((a, i) => (
                              <tr key={i} className="border-b border-neutral-800 last:border-0">
                                <td className="px-4 py-2 text-neutral-200">{a.name ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-400">{a.vendor ?? "—"}</td>
                                <td className="px-4 py-2 font-mono text-xs text-neutral-500">{a.version ?? "—"}</td>
                                <td className="px-4 py-2 text-xs text-neutral-400">{a.hostHostname ? <HostLink host={a.hostHostname} /> : "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  <p className="flex items-center gap-1.5 text-xs text-neutral-600">
                    <ShieldAlert className="h-3.5 w-3.5" /> Counts above are a sampled subset; the
                    assessment reasons over the full tenant totals.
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
