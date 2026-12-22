"use client";

import { smallButton } from "@/components/ui";
import { useEffect, useState } from "react";
import { Shield, AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { buildPrimerHref } from "@/components/primerHandoff";

type BoundPolicy = {
  id: string;
  name: string;
  platform: string;
  enabled: boolean;
};

type RuleGroupState = {
  exists: boolean;
  id: string | null;
  name: string | null;
  enabled: boolean | null;
  installed: string[];
  installedCount: number;
  missing: string[];
  corpusCount: number;
};

type SetupResp = {
  ok: boolean;
  configured: boolean;
  bannedGroupId: string | null;
  ruleGroup: RuleGroupState | null;
  boundPolicies: BoundPolicy[];
  note?: string;
  error?: string;
};

function buildAdoptPrimer(
  bannedGroupId: string,
  policy: BoundPolicy,
  ruleGroupExists: boolean,
  missingCount: number,
): string {
  const action = ruleGroupExists
    ? `append the ${missingCount} missing rule${missingCount === 1 ? "" : "s"}`
    : "create the rule group and install all 11 rules";
  const comment = ruleGroupExists
    ? `Eyas: append missing Shadow-AI rules to existing rule group`
    : `Eyas: initial Shadow-AI rule group adoption`;
  return `Adopt the Shadow-AI Custom IOA rule bundle on prevention policy \`${policy.name}\` (id \`${policy.id}\`, platform ${policy.platform}, bound to host group \`${bannedGroupId}\`). Call extras_shadow_ai_adopt_prevention with prevention_policy_id="${policy.id}", comment="${comment}", mode="detect" — this will ${action}. Then verify with extras_shadow_ai_prevention_status.`;
}

export default function ShadowAiSetupCard() {
  const [data, setData] = useState<SetupResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/shadow-ai/setup", { cache: "no-store" });
      const j = (await r.json()) as SetupResp;
      if (!j.ok) throw new Error(j.error ?? "request failed");
      setData(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  if (loading && !data) {
    return (
      <section className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-5">
        <div className="text-xs text-neutral-500">
          Loading prevention adoption status…
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-lg border border-red-900/60 bg-red-950/30 p-5">
        <div className="flex items-center gap-2 text-xs text-red-300">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
          Couldn&apos;t check the blocking rules
        </div>
        <div className="mt-2 text-sm text-red-200">{error}</div>
      </section>
    );
  }

  if (!data) return null;

  // No group for banned AI tools yet — point operator at /config.
  if (!data.configured) {
    return (
      <section className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-5">
        <div className="flex items-center gap-2 text-xs text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
          No group for banned AI tools yet
        </div>
        <p className="mt-2 max-w-3xl text-sm text-neutral-300">
          {data.note ??
            "Set the group for banned AI tools first."}
        </p>
      </section>
    );
  }

  const rg = data.ruleGroup;
  const boundPolicies = data.boundPolicies;
  const allInstalled =
    rg?.exists &&
    rg.missing.length === 0 &&
    rg.installedCount === rg.corpusCount;

  // No prevention policy bound to the host group yet — adoption can't
  // run because there's no policy to bind the rule group to.
  if (boundPolicies.length === 0) {
    return (
      <section className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-5">
        <div className="flex items-center gap-2 text-xs text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
          The banned group has no prevention policy
        </div>
        <p className="mt-2 max-w-3xl text-sm text-neutral-300">
          Finish the setup above first. The rules need a policy to attach to.
        </p>
      </section>
    );
  }

  // Multiple bound policies — operator picks. Cross-platform deployments
  // (Win + Mac + Linux) typically have one Shadow-AI policy per platform.
  // Today the rule corpus is Windows-only; offer the Windows policy and
  // disable the others with a "future" note.
  const windowsPolicies = boundPolicies.filter(
    (p) => p.platform.toLowerCase() === "windows",
  );
  const otherPolicies = boundPolicies.filter(
    (p) => p.platform.toLowerCase() !== "windows",
  );

  return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div>
            <div className="text-lg font-semibold tracking-tight text-neutral-50">
              {allInstalled
                ? "All blocking rules are in place"
                : rg?.exists
                  ? `${rg.installedCount} of ${rg.corpusCount} blocking rules in place`
                  : `${rg?.corpusCount ?? 11} blocking rules to add`}
            </div>
            <div className="mt-1 text-xs text-neutral-400">
              Used by{" "}
              <span className="text-neutral-200">
                {boundPolicies.map((p) => p.name).join(", ")}
              </span>
              .
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="flex h-7 items-center gap-1 rounded border border-neutral-800 bg-neutral-950 px-2 text-xs text-neutral-400 transition hover:bg-neutral-900 hover:text-neutral-200"
        >
          <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
          Refresh
        </button>
      </div>

      {!allInstalled && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {windowsPolicies.map((p) => (
            <a
              key={p.id}
              href={buildPrimerHref(
                buildAdoptPrimer(
                  data.bannedGroupId!,
                  p,
                  rg?.exists ?? false,
                  rg?.missing.length ?? 0,
                ),
              )}
              title={"Opens in chat. You approve each rule."}
              className={smallButton}
            >
              <Shield className="h-3 w-3" strokeWidth={1.75} />
              Add rules to {p.name}
            </a>
          ))}
          {otherPolicies.map((p) => (
            <span
              key={p.id}
                            className="flex h-8 items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 text-xs font-semibold text-neutral-600"
            >
              <Shield className="h-3 w-3" strokeWidth={1.75} />
              {p.name} ({p.platform}): Windows only for now
            </span>
          ))}
        </div>
      )}

      {rg?.exists && rg.missing.length > 0 && (
        <div className="mt-3 text-xs text-neutral-500">
          Missing: <span className="text-neutral-300">{rg.missing.join(", ")}</span>
        </div>
      )}
    </section>
  );
}
