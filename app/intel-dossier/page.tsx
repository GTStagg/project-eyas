"use client";

import { primaryButton, textField } from "@/components/ui";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";

function DossierInner() {
  const router = useRouter();
  const search = useSearchParams();
  const initial = search.get("q") ?? "";
  const [input, setInput] = useState(initial);
  const [submitted, setSubmitted] = useState<string | null>(initial || null);
  const ref = useRef<AgentRunHandle>(null);

  const canRun = input.trim().length > 0;
  const body = useMemo(
    () => (submitted ? { subject: submitted } : undefined),
    [submitted],
  );

  const run = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setSubmitted(trimmed);
    router.replace(`/intel-dossier?q=${encodeURIComponent(trimmed)}`);
    setTimeout(() => ref.current?.start(), 0);
  };

  useEffect(() => {
    if (initial) setTimeout(() => ref.current?.start(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell title="Threat report">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Threat report" title="Everything Falcon knows about an actor, campaign or keyword, on one page." />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(input);
            }}
          >
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                aria-label="Actor, campaign or keyword"
                placeholder="Threat actor, campaign or keyword, like Wizard Spider"
                autoComplete="off"
                className={textField}
              />
              <button type="submit" disabled={!canRun} title="Read-only. Uses Claude credit." className={primaryButton}>
                Write report
              </button>
            </div>
          </form>

          <div>
            <AgentRun
              ref={ref}
              endpoint="/api/intel-dossier"
              body={body}
              webhookTitle={submitted ? `Dossier · ${submitted}` : "Dossier"}
              webhookSource="intel-dossier"
            />
          </div>
        </div>
      </main>
    </AppShell>
  );
}

export default function DossierPage() {
  return (
    <Suspense fallback={null}>
      <DossierInner />
    </Suspense>
  );
}
