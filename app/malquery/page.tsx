"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";
import { primaryButton, textField } from "@/components/ui";

const HASH_RX = /^[a-fA-F0-9]{32}$|^[a-fA-F0-9]{40}$|^[a-fA-F0-9]{64}$/;

function parseHashes(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((h) => h.trim())
    .filter((h) => HASH_RX.test(h))
    .map((h) => h.toLowerCase());
}

function MalQueryInner() {
  const router = useRouter();
  const search = useSearchParams();
  const initial = search.get("h") ?? "";
  const [input, setInput] = useState(initial);
  const [submitted, setSubmitted] = useState<string[] | null>(() => {
    if (!initial) return null;
    const hs = parseHashes(initial);
    return hs.length > 0 ? hs : null;
  });
  const ref = useRef<AgentRunHandle>(null);

  const detected = useMemo(() => parseHashes(input), [input]);
  const canRun = detected.length > 0 && detected.length <= 25;

  const body = useMemo(
    () => (submitted ? { hashes: submitted } : undefined),
    [submitted],
  );

  const run = (raw: string) => {
    const hs = parseHashes(raw);
    if (hs.length === 0) return;
    setSubmitted(hs);
    router.replace(`/malquery?h=${encodeURIComponent(hs.join(","))}`);
    setTimeout(() => ref.current?.start(), 0);
  };

  useEffect(() => {
    if (initial && parseHashes(initial).length > 0) {
      setTimeout(() => ref.current?.start(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell title="MalQuery">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="MalQuery" title="Find related files in CrowdStrike's malware collection." />

          <div>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="File hashes"
              placeholder="Paste up to 25 file hashes, separated by spaces, commas or new lines"
              rows={4}
              spellCheck={false}
              className={textField}
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-sm text-neutral-400">
                {detected.length > 25
                  ? `${detected.length} hashes. The most at once is 25.`
                  : input.trim()
                    ? `${detected.length} ${detected.length === 1 ? "hash" : "hashes"} recognized`
                    : ""}
              </span>
              <button type="button" onClick={() => run(input)} disabled={!canRun} title="Read-only. Uses Claude credit." className={primaryButton}>
                Find related files
              </button>
            </div>
          </div>

          <AgentRun
            ref={ref}
            endpoint="/api/malquery"
            body={body}
            webhookTitle={
              submitted ? `MalQuery · ${submitted.length} hash(es)` : "MalQuery"
            }
            webhookSource="malquery"
          />
        </div>
      </main>
    </AppShell>
  );
}

export default function MalQueryPage() {
  return (
    <Suspense fallback={null}>
      <MalQueryInner />
    </Suspense>
  );
}
