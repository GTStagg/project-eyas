"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldPlus } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { NeedsAccess, Notice, SkeletonRows, StatTile } from "@/components/ui";
import AgentReport from "@/components/AgentReport";
import { buildPrimerHref } from "@/components/primerHandoff";

type Policy = {
  name?: string;
  platform: string;
  isEnabled: boolean;
  isDefault: boolean;
  precedence?: number;
};
type Posture = {
  policies: Policy[];
  policyCounts: { total: number; enabled: number; disabled: number; enabledNonDefault: number };
  classificationCount: number;
  classifications: string[];
  contentPatternCount: number;
  patternsByCategory: Record<string, number>;
  patternsByRegion: Record<string, number>;
};
type GetResponse = { ok: boolean; scope_pending?: boolean; note?: string; error?: string; posture?: Posture };

// One declarative sentence + the hand-off target. The playbook
// (extras_data_protection_provision_playbook) owns the workflow; the operator
// supplies the load-bearing input (what to protect) in chat. Primers carry
// context the system prompt can't, not workflow boilerplate.
const PROVISION_PRIMER =
  "Provision Data Protection coverage. Load the playbook with extras_data_protection_provision_playbook and proceed — first ask me what sensitive data to protect and on which platform.";

export default function DataProtectionPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<GetResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/data-protection", { cache: "no-store" });
      setData((await r.json()) as GetResponse);
    } catch {
      setData({ ok: false, error: "Couldn't load Data Protection configuration. Refresh to try again." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const posture = data?.posture;
  const scopePending = data?.ok && data?.scope_pending;

  return (
    <AppShell title="Data Protection">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <PageHero eyebrow="Data protection" title="Whether your data-loss policies block, watch or do nothing." />

          {loading && <SkeletonRows rows={4} />}

          {!loading && scopePending && <NeedsAccess what="Data Protection" />}

          {!loading && data && !data.ok && <Notice tone="error">{data.error ?? "Something went wrong."}</Notice>}

          {!loading && posture && (
            <>
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatTile label="Policies" value={posture.policyCounts.total} />
                <StatTile label="Enabled" value={posture.policyCounts.enabled} tone="good" />
                <StatTile label="Custom enabled" value={posture.policyCounts.enabledNonDefault} />
                <StatTile label="Classifications" value={posture.classificationCount} />
                <StatTile label="Content patterns" value={posture.contentPatternCount} />
              </section>

              <AgentReport
                title="Data protection review"
                description="Whether policies block, only watch, or do nothing, and what's firing."
                action="Write review"
                endpoint="/api/data-protection"
                webhookTitle="Data Protection posture"
                webhookSource="data-protection"
              />

              <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-white">Provision coverage</h2>
                    <p className="mt-1 text-sm text-neutral-400">
                      Describe sensitive data to watch for in plain language. The agent drafts and
                      validates the match patterns, then stands up a monitor-first content pattern,
                      classification, and policy — each change approved by you before it lands.
                    </p>
                  </div>
                  <button
                    onClick={() => router.push(buildPrimerHref(PROVISION_PRIMER))}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-800 bg-transparent px-4 py-2 text-xs font-medium text-white hover:border-neutral-600 hover:bg-neutral-900"
                  >
                    <ShieldPlus className="h-3.5 w-3.5" /> Provision coverage
                  </button>
                </div>
              </section>

              {posture.policies.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-neutral-800">
                  <div className="border-b border-neutral-800 px-4 py-3 text-[15px] font-semibold text-neutral-50">
                    Policies
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-neutral-800 text-left text-[13px] text-neutral-400">
                          <th className="px-4 py-2 font-medium">Platform</th>
                          <th className="px-4 py-2 font-medium">Name</th>
                          <th className="px-4 py-2 font-medium">State</th>
                          <th className="px-4 py-2 font-medium">Kind</th>
                          <th className="px-4 py-2 font-medium">Precedence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {posture.policies.map((p, i) => (
                          <tr key={i} className="border-b border-neutral-800 last:border-0">
                            <td className="px-4 py-2 capitalize text-neutral-400">{p.platform}</td>
                            <td className="px-4 py-2 text-neutral-200">{p.name ?? "—"}</td>
                            <td className="px-4 py-2">
                              <span className={`text-xs ${p.isEnabled ? "text-emerald-300" : "text-neutral-500"}`}>
                                {p.isEnabled ? "On" : "Off"}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-xs text-neutral-400">{p.isDefault ? "Default" : "Custom"}</td>
                            <td className="px-4 py-2 text-xs text-neutral-500">{p.precedence ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}
