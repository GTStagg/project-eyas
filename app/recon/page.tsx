"use client";

import { primaryButton, textField } from "@/components/ui";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";

type Kind = "domain" | "email";

const DOMAIN_RX = /^[a-z0-9][a-z0-9.\-]{0,253}$/;
const EMAIL_RX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+$/;

function detectKind(input: string): Kind | "unknown" {
  const t = input.trim().toLowerCase();
  if (!t) return "unknown";
  if (EMAIL_RX.test(t)) return "email";
  if (DOMAIN_RX.test(t)) return "domain";
  return "unknown";
}

function ReconInner() {
  const router = useRouter();
  const search = useSearchParams();
  const initial = search.get("q") ?? "";
  const [input, setInput] = useState(initial);
  const [submitted, setSubmitted] = useState<{
    query: string;
    kind: Kind;
  } | null>(() => {
    if (!initial) return null;
    const k = detectKind(initial);
    if (k === "unknown") return null;
    return { query: initial.toLowerCase(), kind: k };
  });
  const ref = useRef<AgentRunHandle>(null);

  const detected = useMemo(() => detectKind(input), [input]);
  const canRun = input.trim().length > 0 && detected !== "unknown";

  const body = useMemo(
    () =>
      submitted
        ? { query: submitted.query, kind: submitted.kind }
        : undefined,
    [submitted],
  );

  const run = (raw: string) => {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return;
    const kind = detectKind(trimmed);
    if (kind === "unknown") return;
    setSubmitted({ query: trimmed, kind });
    router.replace(`/recon?q=${encodeURIComponent(trimmed)}`);
    setTimeout(() => ref.current?.start(), 0);
  };

  useEffect(() => {
    if (initial && detectKind(initial) !== "unknown") {
      setTimeout(() => ref.current?.start(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell title="Leaked data">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Leaked data" title="Where your domains and emails turn up in breaches, the dark web and paste sites." />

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
                aria-label="Domain or email"
                placeholder="Domain or email address"
                autoComplete="off"
                className={textField}
              />
              <button type="submit" disabled={!canRun} title="Read-only. Uses Claude credit." className={primaryButton}>
                Search
              </button>
            </div>
            {input.trim() && detected === "unknown" && (
              <p className="mt-2 text-sm text-neutral-400">That isn&apos;t a domain or an email address.</p>
            )}
          </form>

          <div>
            <AgentRun
              ref={ref}
              endpoint="/api/recon"
              body={body}
              webhookTitle={
                submitted ? `Recon · ${submitted.query}` : "Recon"
              }
              webhookSource="recon"
            />
          </div>
        </div>
      </main>
    </AppShell>
  );
}

export default function ReconPage() {
  return (
    <Suspense fallback={null}>
      <ReconInner />
    </Suspense>
  );
}
