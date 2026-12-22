"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";
import { primaryButton, textField } from "@/components/ui";

function InvestigateInner() {
  const router = useRouter();
  const search = useSearchParams();
  const initialHost = search.get("host") ?? "";
  const [input, setInput] = useState(initialHost);
  const [submitted, setSubmitted] = useState<string | null>(initialHost || null);
  const ref = useRef<AgentRunHandle>(null);

  const body = useMemo(
    () => (submitted ? { hostname: submitted } : undefined),
    [submitted],
  );

  const run = (host: string) => {
    const trimmed = host.trim();
    if (!trimmed) return;
    setSubmitted(trimmed);
    router.replace(`/investigate?host=${encodeURIComponent(trimmed)}`);
    setTimeout(() => ref.current?.start(), 0);
  };

  // If the URL provides ?host=X on first load, kick off the run automatically.
  useEffect(() => {
    if (initialHost) {
      // start once after mount
      setTimeout(() => ref.current?.start(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell title="Host report">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Host report" title="One read-only report on a host: detections, vulnerabilities and live state." />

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
                aria-label="Hostname"
                placeholder="Hostname"
                autoComplete="off"
                className={textField}
              />
              <button type="submit" disabled={!input.trim()} title="Read-only. Uses Claude credit." className={primaryButton}>
                Write report
              </button>
            </div>
            <p className="mt-2 text-sm text-neutral-500">
              Don&apos;t know the exact name?{" "}
              <Link href="/hosts" className="text-neutral-300 underline underline-offset-4 hover:text-white">
                Find the host
              </Link>
            </p>
          </form>

          <AgentRun
            ref={ref}
            endpoint="/api/investigate"
            body={body}
            webhookTitle={submitted ? `Falcon investigation · ${submitted}` : "Falcon investigation"}
            webhookSource="investigate"
          />
        </div>
      </main>
    </AppShell>
  );
}

export default function InvestigatePage() {
  return (
    <Suspense fallback={null}>
      <InvestigateInner />
    </Suspense>
  );
}
