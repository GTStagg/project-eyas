"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert, X } from "lucide-react";

// Surfaces a non-blocking banner on pages that launch IR (Hosts, Queue,
// detection drill-ins) when the tenant's IR quarantine setup isn't
// `ready`. Click-through to /config's setup card. Read-only — never
// fires writes itself.
//
// The banner is dismissible per-session (sessionStorage) so an operator
// who knowingly hasn't provisioned can suppress it for the rest of the
// tab. Returns to surfaced state on a fresh tab so it doesn't get
// permanently silenced.

type DiagnosticCase =
  | "no_group_id"
  | "group_missing"
  | "A_no_policy"
  | "B_dedicated_single_group"
  | "C_shared_policy"
  | "ready";

type Diagnostic = {
  ok: boolean;
  case?: DiagnosticCase;
  recommended_action?: { label: string; description: string } | null;
  error?: string;
};

const STORAGE_KEY = "ir-readiness-banner-dismissed";

const SHORT_LABEL: Record<Exclude<DiagnosticCase, "ready">, string> = {
  no_group_id: "There's no quarantine group set yet.",
  group_missing: "The quarantine group no longer exists in Falcon.",
  A_no_policy: "The quarantine group has no prevention policy of its own.",
  B_dedicated_single_group: "The quarantine policy isn't strict enough yet.",
  C_shared_policy: "The quarantine policy is shared with other groups.",
};

export default function IrReadinessBanner() {
  const [data, setData] = useState<Diagnostic | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && sessionStorage.getItem(STORAGE_KEY) === "1") {
      setDismissed(true);
      return;
    }
    fetch("/api/ir-quarantine/diagnose")
      .then((r) => r.json())
      .then((d: Diagnostic) => setData(d))
      .catch(() => {
        // Silent — banner is opportunistic, not a hard requirement.
      });
  }, []);

  if (dismissed || !data || !data.ok || !data.case || data.case === "ready") return null;
  const short = SHORT_LABEL[data.case];
  if (!short) return null;

  return (
    <div className="flex items-center gap-3 rounded-lg border border-neutral-800 px-3.5 py-2 text-sm">
      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={2} />
      <p className="min-w-0 flex-1 text-neutral-300">
        Incident response isn&apos;t fully set up. <span className="text-neutral-500">{short}</span>{" "}
        <Link href="/config" className="whitespace-nowrap text-neutral-100 underline underline-offset-4 hover:text-white">
          Finish setup
        </Link>
      </p>
      <button
        type="button"
        onClick={() => {
          setDismissed(true);
          sessionStorage.setItem(STORAGE_KEY, "1");
        }}
        aria-label="Hide until next time"
        title="Hide until next time"
        className="shrink-0 rounded-md p-1 text-neutral-500 hover:text-neutral-100"
      >
        <X className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  );
}
