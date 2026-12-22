"use client";

import { quietButton } from "@/components/ui";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  ArrowRight,
  Loader2,
  AlertTriangle,
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  Activity,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import PageHero from "./PageHero";

// Post-wizard activation checklist. Reads state from existing diagnostic
// endpoints, renders one row per step with a CTA pointing at the
// relevant /config / setup surface. Each row is independently
// loading/ok/needs-action so a single slow probe doesn't stall the page.

type Status = "loading" | "ok" | "needs-action" | "error";

type Row = {
  key: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href: string;
  ctaLabel: string;
  status: Status;
  detail?: string;
};

export default function GettingStartedChecklist() {
  const [rows, setRows] = useState<Row[]>(() => initialRows());

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      probeHealth(),
      probeIrQuarantine(),
      probeShadowAi(),
    ]).then(([health, ir, shadow]) => {
      if (cancelled) return;
      setRows((prev) =>
        prev.map((r) => {
          if (r.key === "anthropic") return mergeHealthRow(r, health, "anthropic");
          if (r.key === "falcon") return mergeHealthRow(r, health, "falcon");
          if (r.key === "scopes") return mergeScopesRow(r, health);
          if (r.key === "ir-quarantine") return mergeIrRow(r, ir);
          if (r.key === "shadow-ai") return mergeShadowAiRow(r, shadow);
          return r;
        }),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const total = rows.length;
  const ready = rows.every((r) => r.status === "ok");

  return (
    <section className="space-y-5">
      <PageHero
        eyebrow="Setup checklist"
        title="What's ready, and what's left to finish."
        right={
          <Link href="/inbox" className={quietButton}>
            Go to Today
          </Link>
        }
      />
      <p role="status" className="text-sm text-neutral-400">
        {rows.some((r) => r.status === "loading")
          ? "Checking your setup."
          : ready
            ? "Everything is set up."
            : `${total - rows.filter((r) => r.status === "ok").length} of ${total} left to do.`}
      </p>

      <ol className="space-y-3">
        {rows.map((r) => (
          <ChecklistRow key={r.key} row={r} />
        ))}
      </ol>
    </section>
  );
}

function ChecklistRow({ row }: { row: Row }) {
  return (
    <li className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-4">
      <div className="flex items-start gap-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900 text-neutral-300">
          <row.icon className="h-4 w-4" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-white">{row.title}</h3>
            <StatusPill status={row.status} />
          </div>
          <p className="mt-1 text-sm text-neutral-400">{row.description}</p>
          {row.detail && (
            <p className="mt-1 text-sm text-amber-300">{row.detail}</p>
          )}
        </div>
        {row.status !== "ok" && (
          <Link
            href={row.href}
            className="shrink-0 inline-flex items-center gap-1.5 self-start rounded border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-300 hover:border-neutral-700 hover:text-white"
          >
            {row.ctaLabel}
            <ArrowRight className="h-3 w-3" strokeWidth={2} />
          </Link>
        )}
      </div>
    </li>
  );
}

function StatusPill({ status }: { status: Status }) {
  if (status === "loading") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-neutral-500">
        <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
        Checking
      </span>
    );
  }
  if (status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-800/60 bg-emerald-950/30 px-2 py-0.5 text-xs text-emerald-200">
        <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
        Ready
      </span>
    );
  }
  if (status === "needs-action") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-800/60 bg-amber-950/30 px-2 py-0.5 text-xs text-amber-200">
        <Circle className="h-3 w-3" strokeWidth={2} />
        To do
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-red-800/60 bg-red-950/30 px-2 py-0.5 text-xs text-red-300">
      <AlertTriangle className="h-3 w-3" strokeWidth={2} />
      Couldn&apos;t check
    </span>
  );
}

// ---------------------------------------------------------------------------
// Initial / merging state helpers
// ---------------------------------------------------------------------------

function initialRows(): Row[] {
  return [
    {
      key: "anthropic",
      title: "Claude",
      description:
        "Your Anthropic key works.",
      icon: KeyRound,
      href: "/config",
      ctaLabel: "Open Settings",
      status: "loading",
    },
    {
      key: "falcon",
      title: "CrowdStrike Falcon",
      description:
        "Your Falcon API client signs in.",
      icon: ShieldCheck,
      href: "/config",
      ctaLabel: "Open Settings",
      status: "loading",
    },
    {
      key: "scopes",
      title: "Falcon permissions",
      description:
        "Each page appears once your API client has the permission it needs.",
      icon: Activity,
      href: "/status",
      ctaLabel: "See permissions",
      status: "loading",
    },
    {
      key: "ir-quarantine",
      title: "Incident response",
      description:
        "Needs a quarantine group with strict prevention policies. Settings can create them for you.",
      icon: ShieldAlert,
      href: "/config",
      ctaLabel: "Finish setup",
      status: "loading",
    },
    {
      key: "shadow-ai",
      title: "Blocking unapproved AI tools",
      description:
        "Stops tools you haven't approved from running on your hosts.",
      icon: Sparkles,
      href: "/shadow-ai",
      ctaLabel: "Set up",
      status: "loading",
    },
  ];
}

type HealthLite = {
  anthropic?: { status?: string; message?: string };
  falconMcp?: { status?: string; message?: string; capabilities?: Record<string, boolean> };
};

async function probeHealth(): Promise<HealthLite | null> {
  try {
    const r = await fetch("/api/health");
    if (!r.ok) return null;
    return (await r.json()) as HealthLite;
  } catch {
    return null;
  }
}

async function probeIrQuarantine(): Promise<{ ok?: boolean; case?: string } | null> {
  try {
    const r = await fetch("/api/ir-quarantine/diagnose");
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function probeShadowAi(): Promise<{ ok?: boolean; ready?: boolean; missing_steps?: string[] } | null> {
  try {
    const r = await fetch("/api/shadow-ai/audit");
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function mergeHealthRow(row: Row, h: HealthLite | null, which: "anthropic" | "falcon"): Row {
  if (!h) return { ...row, status: "error", detail: "The check didn't answer. Reload to try again." };
  const probe = which === "anthropic" ? h.anthropic : h.falconMcp;
  const status = probe?.status;
  if (status === "ok") return { ...row, status: "ok" };
  if (status === "disabled") return { ...row, status: "needs-action", detail: probe?.message };
  return { ...row, status: "needs-action", detail: probe?.message ?? "The check failed." };
}

function mergeScopesRow(row: Row, h: HealthLite | null): Row {
  if (!h) return { ...row, status: "error", detail: "The check didn't answer. Reload to try again." };
  // A surface's flag is false only on a confirmed scope denial.
  const caps = h.falconMcp?.capabilities ?? {};
  const pending = Object.entries(caps).filter(([, v]) => v === false);
  if (pending.length === 0) return { ...row, status: "ok" };
  return {
    ...row,
    status: "needs-action",
    detail: `${pending.length} ${pending.length === 1 ? "area is" : "areas are"} missing a permission.`,
  };
}

function mergeIrRow(row: Row, ir: { ok?: boolean; case?: string } | null): Row {
  if (!ir || ir.ok === false) return { ...row, status: "error", detail: "The check failed. Reload to try again." };
  if (ir.case === "ready") return { ...row, status: "ok" };
  if (ir.case === "no_group_id") return { ...row, status: "needs-action", detail: "No quarantine group is set." };
  if (ir.case === "group_missing")
    return { ...row, status: "needs-action", detail: "The quarantine group no longer exists in Falcon." };
  if (ir.case === "A_no_policy")
    return { ...row, status: "needs-action", detail: "The quarantine group has no prevention policy of its own." };
  if (ir.case === "B_dedicated_single_group")
    return { ...row, status: "needs-action", detail: "The quarantine policy isn't strict enough yet." };
  if (ir.case === "C_shared_policy")
    return { ...row, status: "needs-action", detail: "The quarantine policy is shared with other groups." };
  return { ...row, status: "needs-action", detail: ir.case ?? "Unknown state" };
}

function mergeShadowAiRow(row: Row, s: { ok?: boolean; ready?: boolean; missing_steps?: string[] } | null): Row {
  if (!s) return { ...row, status: "error", detail: "The check didn't answer. Reload to try again." };
  if (s.ok === false) return { ...row, status: "error", detail: "The check failed. Reload to try again." };
  if (s.ready) return { ...row, status: "ok" };
  const detail = s.missing_steps && s.missing_steps.length
    ? s.missing_steps.join("; ")
    : "Not set up on this tenant yet.";
  return { ...row, status: "needs-action", detail };
}
