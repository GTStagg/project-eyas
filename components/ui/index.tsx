// Shared look for buttons, empty states, notices and loading rows. No
// "use client" on purpose: server pages read these class strings directly.

import type { ReactNode } from "react";

const button =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

/** The one main action on a screen. */
export const primaryButton = `${button} bg-brand-600 px-3.5 py-2 text-sm text-white hover:bg-brand-500`;
export const quietButton = `${button} border border-neutral-800 px-3.5 py-2 text-sm text-neutral-200 hover:border-neutral-700 hover:bg-neutral-900`;
/** Row and toolbar actions. */
export const smallButton = `${button} h-8 border border-neutral-800 px-2.5 text-[13px] text-neutral-300 hover:border-neutral-600 hover:text-white`;

/** What a page shows before its report has been run: what you'll get, and the
 *  button that gets it. */
export function StartCard({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-5 rounded-xl border border-neutral-800 bg-neutral-900/30 px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-2xl">
        <p className="text-base font-medium text-neutral-100">{title}</p>
        {children && <div className="mt-1 text-[15px] leading-relaxed text-neutral-400">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "warn", children }: { tone?: "warn" | "error"; children: ReactNode }) {
  const cls = tone === "error" ? "border-red-900 bg-red-950/40 text-red-200" : "border-amber-800 bg-amber-950/40 text-amber-200";
  return (
    <div role="alert" className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export function SkeletonRows({ rows = 5, className = "h-16" }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`animate-pulse rounded-xl bg-neutral-900/70 ${className}`} />
      ))}
    </div>
  );
}

/** A titled block of a page. */
export function Section({
  id,
  title,
  count,
  hint,
  right,
  children,
}: {
  id?: string;
  title: ReactNode;
  count?: number;
  hint?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20">
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-neutral-50">
            {title}
            {count !== undefined && <span className="ml-2 text-base font-normal text-neutral-500">{count.toLocaleString()}</span>}
          </h2>
          {hint && <p className="mt-0.5 text-sm text-neutral-400">{hint}</p>}
        </div>
        {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
      </div>
      {children}
    </section>
  );
}

export function EmptyRow({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-neutral-800 px-4 py-8 text-center text-sm text-neutral-400">{children}</div>;
}

/** A number that matters, and what it means. */
export function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** Only for a number that needs attention. */
  tone?: "warn" | "bad" | "good";
}) {
  const color = tone === "bad" ? "text-red-300" : tone === "warn" ? "text-amber-300" : tone === "good" ? "text-emerald-300" : "text-neutral-50";
  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/30 px-4 py-3.5">
      <div className="text-[13px] text-neutral-400">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-neutral-500">{sub}</div>}
    </div>
  );
}

const SEVERITY_TONE: Record<string, string> = {
  critical: "bg-red-950/70 text-red-200",
  high: "bg-orange-950/70 text-orange-200",
  medium: "bg-amber-950/60 text-amber-200",
  low: "bg-sky-950/60 text-sky-200",
};

export function severityName(severity: number | undefined | null): string {
  if (severity == null) return "Unknown";
  if (severity >= 80) return "Critical";
  if (severity >= 60) return "High";
  if (severity >= 40) return "Medium";
  if (severity >= 20) return "Low";
  return "Informational";
}

export function SeverityBadge({ name }: { name: string }) {
  return (
    <span className={`inline-block shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ${SEVERITY_TONE[name.toLowerCase()] ?? "bg-neutral-800 text-neutral-300"}`}>
      {name}
    </span>
  );
}

export const textField = "w-full rounded-lg border border-neutral-800 bg-neutral-900/30 px-3.5 py-2.5 text-[15px] text-neutral-100 placeholder:text-neutral-500 focus:border-neutral-600";

/** Falcon hasn't granted this API client the access a page needs. */
export function NeedsAccess({ what, detail }: { what: string; detail?: ReactNode }) {
  return (
    <Notice tone="warn">
      <strong className="font-semibold">This page needs the {what} permission.</strong>{" "}
      {detail ?? "Add it to your Falcon API client and refresh."}
    </Notice>
  );
}
