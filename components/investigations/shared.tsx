"use client";

import type { InvestigationSummary, Verdict } from "@/lib/investigations/types";

export const VERDICT_LABEL: Record<Verdict, string> = {
  true_positive: "True positive",
  false_positive: "False positive",
  inconclusive: "Inconclusive",
};

export const VERDICT_MEANING: Record<Verdict, string> = {
  true_positive: "Someone or something did what Falcon says, and it was malicious or not allowed. It counts even if Falcon blocked it.",
  false_positive: "The activity is harmless and expected. You know what it is and why it ran.",
  inconclusive: "There isn't enough to tell. Nothing changes in Falcon.",
};

const VERDICT_STYLE: Record<Verdict, string> = {
  true_positive: "border-red-800 bg-red-950/60 text-red-200",
  false_positive: "border-teal-800 bg-teal-950/60 text-teal-200",
  inconclusive: "border-neutral-700 bg-neutral-900 text-neutral-300",
};

export function VerdictChip({ verdict, prefix }: { verdict: Verdict; prefix?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${VERDICT_STYLE[verdict]}`}>
      {prefix ? `${prefix} ` : ""}
      {prefix ? VERDICT_LABEL[verdict].toLowerCase() : VERDICT_LABEL[verdict]}
    </span>
  );
}

export function severityBar(severity: number): string {
  if (severity >= 80) return "bg-red-500";
  if (severity >= 60) return "bg-orange-500";
  if (severity >= 40) return "bg-amber-500";
  return "bg-neutral-600";
}

export function ago(at: number | string | undefined | null): string {
  const t = typeof at === "string" ? Date.parse(at) : at;
  if (!t || Number.isNaN(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

/** A time ahead, such as "tomorrow 9:00" or "Mon 9:00". */
export function when(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return time;
  return days === 1 ? `tomorrow ${time}` : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function postJson<T extends object>(url: string, body: unknown = {}): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!r.ok || j.ok === false) throw new Error(j.error ?? "Something went wrong. Try again.");
  return j;
}

export const isRunning = (i: Pick<InvestigationSummary, "status"> | null) => i?.status === "running";

export { primaryButton, quietButton } from "../ui";
