"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import type { MatchGroup, MatchPreview, PlanStatus, StepResult } from "@/lib/investigations/types";
import { Look } from "../Look";
import { ago, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Run = { status: PlanStatus; title?: string; result: StepResult | null };
type View = { at: "checking" } | { at: "error"; message: string } | { at: "list"; preview: MatchPreview } | { at: "run"; run: Run };

const endpoint = (id: string) => `/api/investigations/${id}/matching`;

/** After a verdict lands: the other open detections on the host by activity,
 *  and one confirmation for the ones that are ticked. Matches start ticked. `expanded` also shows the different
 *  activity straight away, where there is room for a long list. */
export default function Matching({ id, expanded = false, onDone }: { id: string; expanded?: boolean; onDone?: () => void }) {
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

  const confirm = async (preview: MatchPreview, picks: number[], title: string) => {
    setBusy(true);
    try {
      await postJson(endpoint(id), { hash: preview.hash, picks });
      setView({ at: "run", run: { status: "executing", title, result: null } });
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

  return <Choose preview={view.preview} expanded={expanded} busy={busy} onConfirm={confirm} onRefresh={again} />;
}

function Choose({ preview, expanded, busy, onConfirm, onRefresh }: {
  preview: MatchPreview;
  expanded: boolean;
  busy: boolean;
  onConfirm: (preview: MatchPreview, picks: number[], title: string) => Promise<void>;
  onRefresh: () => void;
}) {
  const fp = preview.verdict === "false_positive";
  // Positions in the list: that is how the server knows them.
  const rows = preview.groups.map((g, i) => ({ g, i }));
  const same = rows.filter((r) => r.g.same);
  const different = rows.filter((r) => !r.g.same);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(same.map((r) => r.i)));
  const [showDifferent, setShowDifferent] = useState(expanded);
  const toggle = (i: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(i)) n.add(i);
      return n;
    });

  const total = (list: typeof rows) => list.reduce((n, r) => n + r.g.items.length, 0);
  const count = total(rows.filter((r) => picked.has(r.i)));
  const left =
    preview.left > 0 &&
    (fp
      ? `${plural(preview.left, "other undecided detection")} on this host ${preview.left === 1 ? "is" : "are"} different and won't change.`
      : `${plural(preview.left, "more detection")} can't be decided here, because the command is missing, too long to show in full, or was decided both ways before. Use Falcon for ${preview.left === 1 ? "it" : "those"}.`);

  if (!preview.hash) {
    return (
      <>
        <p className="text-sm text-neutral-300">{fp ? "No other open detections match what you decided." : "Nothing else here to decide."}</p>
        {left && <p className="mt-1 text-sm text-neutral-500">{left}</p>}
        <button type="button" className={`${quietButton} mt-3`} onClick={onRefresh}>Check again</button>
      </>
    );
  }
  return (
    <>
      {same.length > 0 ? (
        <>
          <p className="text-[15px] font-medium text-neutral-50">{plural(total(same), "repeat")} of what you already decided</p>
          <p className="mt-1 text-sm text-neutral-400">
            The same file, account and command{fp ? " set off the same detection" : ""}. Only long numbers in file names may differ.
          </p>
          <GroupList rows={same} picked={picked} onToggle={toggle} />
        </>
      ) : (
        <p className="text-sm text-neutral-300">No other open detections match what you decided.</p>
      )}

      {different.length > 0 && (
        <div className="mt-4">
          {showDifferent ? (
            <>
              <p className="text-[15px] font-medium text-neutral-50">Different activity</p>
              <p className="mt-1 text-sm text-neutral-400">Read each command, then tick only the ones you know are real threats.</p>
              <GroupList rows={different} picked={picked} onToggle={toggle} />
            </>
          ) : (
            <button type="button" className={quietButton} onClick={() => setShowDifferent(true)}>
              Show {plural(total(different), "different detection")}
            </button>
          )}
        </div>
      )}
      {left && <p className="mt-3 text-sm text-neutral-500">{left}</p>}
      {preview.partial && <p className="mt-1 text-sm text-amber-300">This host has more than Eyas can check at once. Check again after this.</p>}

      {(same.length > 0 || showDifferent) && (
        <div className="sticky -bottom-4 -mb-4 mt-4 border-t border-neutral-800 bg-neutral-950 pb-6 pt-3">
          <button
            type="button"
            className={primaryButton}
            disabled={busy || count === 0}
            onClick={() =>
              void onConfirm(preview, [...picked], fp ? `Closing ${plural(count, "detection")} as false positive` : `Marking ${plural(count, "detection")} true positive`)
            }
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {fp ? `Close ${count} as false positive` : `Mark ${count} true positive`}
          </button>
          <p className="mt-2 text-xs text-neutral-500">
            {preview.impact} To undo: {preview.undo.charAt(0).toLowerCase() + preview.undo.slice(1)}
          </p>
        </div>
      )}
    </>
  );
}

/** The folder matters: the same file run from two places is two activities. */
const shortPath = (path: string) => path.replace(/^\\Device\\HarddiskVolume\d+\\/i, "");

export function GroupList({ rows, picked, onToggle }: {
  rows: Array<{ g: MatchGroup; i: number }>;
  picked: Set<number>;
  onToggle: (i: number) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="mt-3 divide-y divide-neutral-800 rounded-lg border border-neutral-800">
      {rows.map(({ g, i }) => {
        const names = g.names.join(", ");
        // One line for each command that differs, so a run of repeats is short.
        const commands = [...new Set(g.items.map((d) => d.command))];
        const facts = [g.user, g.file && shortPath(g.file), g.sha256 && `hash ${g.sha256.slice(0, 8)}`].filter(Boolean).join(" · ");
        return (
          <li key={i} className="px-3 py-2.5 [overflow-wrap:anywhere]">
            <div className="flex items-start gap-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input type="checkbox" checked={picked.has(i)} onChange={() => onToggle(i)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" />
                <span className={`mt-0.5 h-4 w-1 shrink-0 rounded-full ${severityBar(g.severity)}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-neutral-100">
                    {names} <span className="text-neutral-500">×{g.items.length}</span>
                  </span>
                  {facts && <span className="block text-xs text-neutral-500">{facts}</span>}
                  {open !== i && <code className="mt-1 line-clamp-3 font-mono text-xs text-neutral-400">{commands[0]}</code>}
                </span>
              </label>
              <button
                type="button"
                aria-expanded={open === i}
                aria-label={`Full details for ${names}`}
                className="rounded p-1 text-neutral-500 hover:text-neutral-200"
                onClick={() => setOpen(open === i ? null : i)}
              >
                <ChevronRight className={`h-4 w-4 transition-transform ${open === i ? "rotate-90" : ""}`} />
              </button>
            </div>
            {open === i && (
              <div className="mt-2 space-y-2 pl-7 text-xs text-neutral-400">
                {g.sha256 && <p className="break-all">File hash: <Look kind="file" value={g.sha256} label={g.file?.split("\\").pop()}>{g.sha256}</Look></p>}
                {g.items[0].at && <p>Latest {ago(g.items.reduce((a, d) => (d.at && d.at > a ? d.at : a), g.items[0].at))}</p>}
                {commands.map((c) => (
                  <code key={c} className="block font-mono">{c}</code>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
