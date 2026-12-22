"use client";

import { useRef, useState } from "react";
import { KeyRound } from "lucide-react";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";

export default function IdentityPage() {
  const ref = useRef<AgentRunHandle>(null);
  const [hasRun, setHasRun] = useState(false);

  return (
    <AppShell title="Identity protection">
      <main className="flex-1 px-6 py-8 sm:py-10">
        <div className="mx-auto max-w-4xl animate-fade-in-up space-y-8">
          <PageHero
            icon={KeyRound}
            eyebrow="Identity Protection"
            title="Risky identities, active threats, sensor posture."
            subtitle="Risky users, active detections, and enforcement gaps from Falcon Identity Protection."
            right={
              <button
                onClick={() => {
                  setHasRun(true);
                  ref.current?.start();
                }}
                className="flex items-center gap-1.5 rounded-md bg-brand-600 px-6 py-3 text-[13px] font-medium text-white transition-[background-color,box-shadow] duration-150 hover:bg-brand-500"
              >
                {hasRun ? "Regenerate" : "Generate report"}
              </button>
            }
          />
          <AgentRun
            ref={ref}
            endpoint="/api/identity"
            body={{}}
            webhookTitle="Identity Protection posture"
            webhookSource="identity"
            emptyHint={
              <div className="border border-dashed border-neutral-800 bg-neutral-950/60 p-8 text-center">
                <div className="text-lg font-semibold text-white">
                  Click <span className="text-oxblood-400">Generate report</span> to start.
                </div>
              </div>
            }
          />
        </div>
      </main>
    </AppShell>
  );
}
