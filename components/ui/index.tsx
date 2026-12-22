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
