"use client";

import { NeedsAccess, Notice, SkeletonRows, StatTile } from "@/components/ui";
import { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";

type Settings = Record<string, string | boolean | undefined>;

type Policy = {
  id: string;
  name: string;
  platform: string;
  enabled: boolean;
  description?: string;
  groups?: { id: string; name: string }[];
  settings: Settings;
  flags: string[];
};

type PostureResp = {
  ok: boolean;
  scope_pending?: boolean;
  note?: string;
  error?: string;
  items?: Policy[];
  count?: number;
  platform_counts?: Record<string, number>;
  summary?: { total: number; disabled: number; detect_only: number };
};

const FLAG_LABEL: Record<string, string> = {
  disabled: "Switched off",
  ml_detect_only: "Machine learning only detects",
  cloud_av_detect_only: "Cloud antivirus only detects",
};

export default function PreventionPage() {
  const [data, setData] = useState<PostureResp | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/prevention-policies", { cache: "no-store" })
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
    <AppShell title="Prevention policies">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-8">
          <PageHero eyebrow="Prevention policies" title="Which policies block, which only detect, and which are off." />

          {loading && <SkeletonRows rows={6} />}

          {!loading && data && !data.ok && (
            <Notice tone="error">Falcon didn&apos;t return prevention policies. Refresh to try again. ({data.error})</Notice>
          )}

          {!loading && data?.ok && data.scope_pending && <NeedsAccess what="Prevention Policies (Read)" />}

          {!loading && data?.ok && !data.scope_pending && data.items && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatTile label="Switched off" value={data.summary?.disabled ?? 0} tone={data.summary?.disabled ? "warn" : undefined} />
                <StatTile
                  label="Only detecting"
                  value={data.summary?.detect_only ?? 0}
                  tone={data.summary?.detect_only ? "warn" : undefined}
                  sub="They report threats but don't block them"
                />
                <StatTile
                  label="All policies"
                  value={data.summary?.total ?? data.items.length}
                  sub={Object.entries(data.platform_counts ?? {})
                    .map(([p, n]) => `${p.replace(/_/g, " ")} ${n}`)
                    .join(", ")}
                />
              </div>
              <div className="overflow-x-auto rounded-xl border border-neutral-800">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="text-[13px] text-neutral-400">
                    <tr>
                      {["Policy", "Status", "Machine learning", "Cloud antivirus"].map((h) => (
                        <th key={h} className="px-4 py-2.5 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted(data.items).map((p) => (
                      <tr key={p.id} className="border-t border-neutral-800 align-top">
                        <td className="px-4 py-3">
                          <div className="font-medium text-neutral-50">{p.name}</div>
                          <div className="mt-0.5 text-[13px] text-neutral-500">
                            {[p.platform.replace(/_/g, " "), p.description].filter(Boolean).join(" · ")}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {p.flags.length === 0 ? (
                            <span className="text-neutral-400">Blocking</span>
                          ) : (
                            p.flags.map((f) => (
                              <div key={f} className="text-amber-300">
                                {FLAG_LABEL[f] ?? f}
                              </div>
                            ))
                          )}
                        </td>
                        <td className="px-4 py-3 text-neutral-400">
                          <Levels detect={p.settings.ml_detection} prevent={p.settings.ml_prevention} />
                        </td>
                        <td className="px-4 py-3 text-neutral-400">
                          <Levels detect={p.settings.cloud_anti_malware_detection} prevent={p.settings.cloud_anti_malware_prevention} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </main>
    </AppShell>
  );
}

/** Policies that are on but not blocking first, then the ones switched off. */
function sorted(items: Policy[]): Policy[] {
  const rank = (p: Policy) => (p.flags.length === 0 ? 2 : p.flags.includes("disabled") ? 1 : 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function level(v: string | boolean | undefined): string | null {
  if (v === undefined) return null;
  const words = String(v).replace(/_/g, " ").toLowerCase();
  return words === "disabled" ? "off" : words;
}

function Levels({ detect, prevent }: { detect?: string | boolean; prevent?: string | boolean }) {
  const d = level(detect);
  const p = level(prevent);
  if (!d && !p) return <>—</>;
  return (
    <>
      <div>Detect: {d ?? "unknown"}</div>
      <div>Block: {p ?? "unknown"}</div>
    </>
  );
}
