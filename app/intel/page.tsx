"use client";

import { useRef, useState } from "react";
import { UserSearch } from "lucide-react";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";
import IntelHuntPanel from "@/components/IntelHuntPanel";

export default function IntelPage() {
  const ref = useRef<AgentRunHandle>(null);
  const [hasRun, setHasRun] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell title="Intel">
      <main className="flex-1 px-6 py-8 sm:py-10">
        <div className="mx-auto max-w-4xl animate-fade-in-up space-y-8">
          <PageHero
            icon={UserSearch}
            eyebrow="Adversary exposure"
            title="Adversaries with evidence in your tenant."
            subtitle="Adversaries seen in the last 90 days of detections and indicator matches, attributed via Falcon Adversary Intelligence."
            right={
              <button
                onClick={() => {
                  setHasRun(true);
                  ref.current?.start();
                }}
                className="flex items-center gap-1.5 rounded-md bg-brand-600 px-6 py-3 text-[13px] font-medium text-white transition-[background-color,box-shadow] duration-150 hover:bg-brand-500"
              >
                {hasRun ? "Regenerate" : "Generate exposure report"}
              </button>
            }
          />

          <IntelHuntPanel />

          <div>
            <AgentRun
              ref={ref}
              endpoint="/api/intel"
              webhookTitle={`Adversary exposure · ${today}`}
              webhookSource="intel"
              emptyHint={
                <div className="border border-dashed border-neutral-800 bg-neutral-950/60 p-8 text-center">
                  <div className="text-lg font-semibold text-white">
                    Click{" "}
                    <span className="text-oxblood-400">Generate exposure report</span> to
                    start.
                  </div>
                  <p className="mt-2 text-base text-neutral-400">
                    Surfaces only adversaries with evidence in your tenant. If none match, that&rsquo;s the headline.
                  </p>
                </div>
              }
            />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
