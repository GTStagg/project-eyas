"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AgentRun, { type AgentRunHandle } from "@/components/AgentRun";
import PageHero from "@/components/PageHero";
import { primaryButton, textField } from "@/components/ui";

type ArtifactKind =
  | "sha256"
  | "sha1"
  | "md5"
  | "ipv4"
  | "ipv6"
  | "domain"
  | "url"
  | "unknown";

type Mode = "lookup" | "lineage";

function detectKind(input: string): ArtifactKind {
  const t = input.trim();
  if (!t) return "unknown";
  if (/^[a-f0-9]{64}$/i.test(t)) return "sha256";
  if (/^[a-f0-9]{40}$/i.test(t)) return "sha1";
  if (/^[a-f0-9]{32}$/i.test(t)) return "md5";
  if (/^https?:\/\//i.test(t)) return "url";
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(t)) return "ipv4";
  if (/^[0-9a-f:]+$/i.test(t) && t.includes("::")) return "ipv6";
  if (/^[0-9a-f:]+$/i.test(t) && t.split(":").length >= 3) return "ipv6";
  if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(t))
    return "domain";
  return "unknown";
}

function kindLabel(kind: ArtifactKind): string {
  switch (kind) {
    case "sha256":
      return "SHA-256";
    case "sha1":
      return "SHA-1";
    case "md5":
      return "MD5";
    case "ipv4":
      return "IPv4";
    case "ipv6":
      return "IPv6";
    case "domain":
      return "Domain";
    case "url":
      return "URL";
    default:
      return "unrecognized";
  }
}

const HASH_KINDS: ArtifactKind[] = ["sha256", "sha1", "md5"];

function PivotInner() {
  const router = useRouter();
  const search = useSearchParams();
  const initial = search.get("q") ?? "";
  const initialMode = (search.get("mode") as Mode | null) ?? "lookup";

  const [input, setInput] = useState(initial);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [submitted, setSubmitted] = useState<{
    artifact: string;
    kind: ArtifactKind;
    mode: Mode;
  } | null>(
    initial && detectKind(initial) !== "unknown"
      ? { artifact: initial, kind: detectKind(initial), mode: initialMode }
      : null,
  );
  const ref = useRef<AgentRunHandle>(null);

  const detected = useMemo(() => detectKind(input), [input]);
  const isHash = HASH_KINDS.includes(detected);
  const canRun = input.trim().length > 0 && detected !== "unknown";

  const endpoint = submitted?.mode === "lineage" ? "/api/threat-graph" : "/api/lookup";
  const body = useMemo(() => {
    if (!submitted) return undefined;
    if (submitted.mode === "lineage") {
      return { indicator: submitted.artifact, indicator_type: submitted.kind };
    }
    return { artifact: submitted.artifact, kind: submitted.kind };
  }, [submitted]);

  const run = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const kind = detectKind(trimmed);
    if (kind === "unknown") return;
    const finalMode: Mode = HASH_KINDS.includes(kind) ? mode : "lookup";
    setSubmitted({ artifact: trimmed, kind, mode: finalMode });
    const params = new URLSearchParams({ q: trimmed });
    if (finalMode === "lineage") params.set("mode", "lineage");
    router.replace(`/pivot?${params.toString()}`);
    setTimeout(() => ref.current?.start(), 0);
  };

  useEffect(() => {
    if (submitted) {
      setTimeout(() => ref.current?.start(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell title="Indicator">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Indicator" title="Look up a hash, IP, domain or URL across Falcon." />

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
                aria-label="Indicator"
                placeholder="Hash, IP address, domain or URL"
                autoComplete="off"
                spellCheck={false}
                className={textField}
              />
              <button type="submit" disabled={!canRun} title="Read-only. Uses Claude credit." className={primaryButton}>
                Look up
              </button>
            </div>
            {input.trim() && (
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-400">
                <span>{detected === "unknown" ? "That isn't a hash, IP address, domain or URL." : `${kindLabel(detected)} recognized`}</span>
                {isHash && (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={mode === "lineage"}
                      onChange={(e) => setMode(e.target.checked ? "lineage" : "lookup")}
                      className="accent-brand-500"
                    />
                    Show which processes and hosts ran it instead
                  </label>
                )}
              </div>
            )}
          </form>

          <AgentRun
            ref={ref}
            endpoint={endpoint}
            body={body}
            webhookTitle={
              submitted
                ? `${submitted.mode === "lineage" ? "Execution lineage" : "Artifact lookup"} · ${submitted.artifact}`
                : "Artifact pivot"
            }
            webhookSource={submitted?.mode === "lineage" ? "threat-graph" : "lookup"}
          />
        </div>
      </main>
    </AppShell>
  );
}

export default function PivotPage() {
  return (
    <Suspense fallback={null}>
      <PivotInner />
    </Suspense>
  );
}
