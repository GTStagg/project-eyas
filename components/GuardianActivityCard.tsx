"use client";

// AI-agent-activity snapshot for the /shadow-ai (AI) page — falcon-mcp 0.19.0
// Guardian (AIDR:read). Fetched on load so the page immediately answers "what AI
// agents are running in this tenant, and is anything scoring hot." The elevated
// Agentic Threat Scores are the act-now signal. "Run full review" reveals the
// agentic Guardian decision document inline (with its own follow-up chat).
//
// Gated: on scope_pending / error the card renders nothing (the page's
// unsanctioned-tooling scan below stands on its own).

import { Section, SkeletonRows, StatTile, smallButton } from "@/components/ui";
import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { AgentToolPanel, AGENT_TOOLS } from "./panels/AgentToolPanel";

type Summary = {
  window: string;
  agents: number;
  sessions: number;
  products: number;
  topProducts: { name: string; count: number }[];
  detections: { hosts: number; maxScore: number };
  topScored: { agentId: string; product: string; score: number }[];
  elevatedCount: number;
};

function scoreTone(score: number): string {
  if (score >= 90) return "border-oxblood-800 bg-oxblood-900/50 text-red-200";
  if (score >= 70) return "border-orange-800 bg-orange-900/50 text-orange-200";
  if (score >= 40) return "border-amber-800 bg-amber-900/40 text-amber-100";
  return "border-sky-800 bg-sky-900/40 text-sky-200";
}

export default function GuardianActivityCard() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hidden, setHidden] = useState(false);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"review" | "prompts" | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/guardian/inventory", { cache: "no-store" });
        const j = await r.json();
        if (j?.ok && j.summary) setSummary(j.summary as Summary);
        else setHidden(true); // scope_pending or malformed → degrade cleanly
      } catch {
        setHidden(true);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  if (hidden) return null;

  if (!ready || !summary) return <SkeletonRows rows={1} className="h-32" />;

  const elevated = summary.topScored.filter((s) => s.score >= 70).slice(0, 6);

  return (
    <Section
      title="AI agents on your hosts"
      hint={`Last ${summary.window}.`}
      right={
        <>
          <button
            type="button"
            aria-pressed={mode === "prompts"}
            onClick={() => setMode((m) => (m === "prompts" ? null : "prompts"))}
            className={smallButton}
          >
            {mode === "prompts" ? "Hide prompts" : "Look at prompts"}
          </button>
          <button
            type="button"
            aria-pressed={mode === "review"}
            onClick={() => setMode((m) => (m === "review" ? null : "review"))}
            className={smallButton}
          >
            {mode === "review" ? "Hide review" : "Review them"}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Agents" value={String(summary.agents)} />
        <StatTile label="Sessions" value={String(summary.sessions)} />
        <StatTile label="Products" value={String(summary.products)} />
        <StatTile
          label="High risk"
          value={String(summary.elevatedCount)}
          tone={summary.elevatedCount > 0 ? "bad" : undefined}
        />
      </div>

      {/* Act-now signal: agents with a hot Agentic Threat Score. */}
      {elevated.length > 0 ? (
        <div className="mt-4 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2.5">
          <div className="flex items-center gap-2 text-[13px] text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span>
              {summary.elevatedCount} {summary.elevatedCount === 1 ? "agent has" : "agents have"} a threat score of 70 or more.
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {elevated.map((s) => (
              <span
                key={s.agentId}
                title={`Agent ${s.agentId}`}
                className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${scoreTone(s.score)}`}
              >
                {s.product} · {s.score}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 text-[12px] text-neutral-500">
          None of them has a high threat score.
        </div>
      )}

      {/* Product mix */}
      {summary.topProducts.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-neutral-600">Products</span>
          {summary.topProducts.map((p) => (
            <span
              key={p.name}
              className="rounded border border-neutral-800 bg-neutral-900/60 px-1.5 py-0.5 font-mono text-[11px] text-neutral-300"
            >
              {p.name} <span className="text-neutral-500">{p.count}</span>
            </span>
          ))}
        </div>
      ) : null}

      {/* Full agentic review / prompt inspection — mounted on demand. */}
      {mode ? (
        <div className="mt-4 border-t border-neutral-800/80 pt-4">
          <AgentToolPanel tool={AGENT_TOOLS[mode === "prompts" ? "guardian-prompts" : "guardian"]} />
        </div>
      ) : null}
    </Section>
  );
}
