"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import type { MatchPreview, PlanStatus, StepResult } from "@/lib/investigations/types";
import { ago, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Run = { status: PlanStatus; title?: string; result: StepResult | null };
type View = { at: "checking" } | { at: "error"; message: string } | { at: "list"; preview: MatchPreview } | { at: "run"; run: Run };

const endpoint = (id: string) => `/api/investigations/${id}/matching`;

/** After a verdict lands: the other open detections on the host that are the
 *  same activity, and one confirmation that covers them. */
export default function Matching({ id, onDone }: { id: string; onDone?: () => void }) {
  const [view, setView] = useState<View>({ at: "checking" });
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const readRun = useCallback(async (): Promise<Run | null> => {
    const r = await fetch(endpoint(id), { cache: "no-store" });
    if (!r.ok) throw new Error("Couldn't check how it went. Reload the page.");
    return ((await r.json()) as { plan: Run | null }).plan;
  }, [id]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const run = await readRun();
        // One that didn't finish stays up until someone moves past it: it may
        // have changed something in Falcon.
        const show = run && (run.status === "executing" || (attempt === 0 && run.status !== "done"));
        const next: View = show ? { at: "run", run } : { at: "list", preview: await postJson<MatchPreview>(endpoint(id), {}) };
        if (live) setView(next);
      } catch (e) {
        if (live) setView({ at: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      live = false;
    };
  }, [id, attempt, readRun]);

  const running = view.at === "run" && view.run.status === "executing";
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      readRun()
        .then((run) => {
          if (!run || run.status === "executing") return;
          setView({ at: "run", run });
          onDone?.();
        })
        .catch(() => {});
    }, 1500);
    return () => window.clearInterval(t);
  }, [running, readRun, onDone]);

  const again = () => {
    setView({ at: "checking" });
    setAttempt((n) => n + 1);
  };

  const confirm = async (preview: MatchPreview) => {
    setBusy(true);
    try {
      await postJson(endpoint(id), { hash: preview.hash });
      setView({ at: "run", run: { status: "executing", title: preview.title, result: null } });
    } catch (e) {
      setView({ at: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  if (view.at === "checking") {
    return (
      <p className="flex items-center gap-2 text-sm text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Looking for more of the same on this host…
      </p>
    );
  }
  if (view.at === "error") {
    return (
      <>
        <p role="alert" className="text-sm text-amber-300">{view.message}</p>
        <button type="button" className={`${quietButton} mt-3`} onClick={again}>Check again</button>
      </>
    );
  }
  if (view.at === "run") {
    const { status, title, result } = view.run;
    const good = status === "done";
    return (
      <div aria-live="polite">
        <p className="flex items-center gap-2 text-[15px] font-medium text-neutral-100">
          {status === "executing" ? <Loader2 className="h-4 w-4 animate-spin text-neutral-400" /> : good && <Check className="h-4 w-4 text-teal-400" />}
          {status === "executing" ? "Updating Falcon…" : good ? "Falcon is updated" : "It didn't finish"}
        </p>
        <p className={`mt-1 text-sm ${status === "executing" || good ? "text-neutral-400" : "text-amber-300"}`}>
          {result?.detail ??
            (status === "executing" ? title : status === "interrupted" ? "Eyas restarted partway through. Check Falcon for what took effect." : "Check Falcon for what took effect.")}
        </p>
        {status !== "executing" && <button type="button" className={`${quietButton} mt-3`} onClick={again}>Check for more</button>}
      </div>
    );
  }

  const { preview } = view;
  const others =
    preview.others > 0 ? `${plural(preview.others, "other undecided detection")} on this host ${preview.others === 1 ? "is" : "are"} different and won't change.` : "";
  if (!preview.hash) {
    return (
      <>
        <p className="text-sm text-neutral-300">No other open detections match what you decided.</p>
        {others && <p className="mt-1 text-sm text-neutral-500">{others}</p>}
        <button type="button" className={`${quietButton} mt-3`} onClick={again}>Check again</button>
      </>
    );
  }
  const fp = preview.verdict === "false_positive";
  return (
    <>
      <p className="text-[15px] font-medium text-neutral-50">{preview.title}?</p>
      <div className="mt-1.5 space-y-1 text-sm text-neutral-400">
        <p>
          The same file, account and command{fp ? " set off the same detection" : ""} as ones you already decided. Only long numbers in file names may differ.
        </p>
        <p>{preview.impact}</p>
        <p>To undo: {preview.undo.charAt(0).toLowerCase() + preview.undo.slice(1)}</p>
      </div>
      <ul className="mt-3 divide-y divide-neutral-800 rounded-lg border border-neutral-800">
        {preview.groups.map((g, i) => (
          <li key={i}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-2.5 hover:bg-neutral-900/70 [&::-webkit-details-marker]:hidden">
                <span className={`mt-1 h-4 w-1 shrink-0 rounded-full ${severityBar(g.severity)}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-neutral-100">
                    {g.names.join(", ")} <span className="text-neutral-500">×{g.items.length}</span>
                  </span>
                  <span className="block truncate font-mono text-xs text-neutral-500 group-open:hidden">{g.items[0].command}</span>
                </span>
                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-90" />
              </summary>
              <ul className="space-y-2 px-3 pb-3 pl-7">
                {g.items.map((d, n) => (
                  <li key={n} className="text-xs text-neutral-400">
                    {d.at && <span className="block text-neutral-500">{ago(d.at)}</span>}
                    <code className="block break-words font-mono">{d.command}</code>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {others && <p className="mt-3 text-sm text-neutral-500">{others}</p>}
      {preview.partial && <p className="mt-1 text-sm text-amber-300">This host has more than Eyas can check at once. Check again after this.</p>}
      <button type="button" className={`${primaryButton} mt-4`} disabled={busy} onClick={() => void confirm(preview)}>
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {fp ? "Close" : "Mark"} {preview.count} in Falcon
      </button>
    </>
  );
}
