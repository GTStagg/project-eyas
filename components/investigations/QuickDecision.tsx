"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { QuickVerdict, VerdictPreview } from "@/lib/investigations/types";
import { VERDICT_LABEL, VERDICT_MEANING, plural, postJson, primaryButton, quietButton } from "./shared";

export type Asking = QuickVerdict | "later";

/** Whole mornings are easier to plan around than "in 24 hours". */
export function laterOptions(now = new Date()): Array<{ label: string; until: number }> {
  const morning = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9).getTime();
  const toMonday = (8 - now.getDay()) % 7 || 7;
  return [
    { label: "Tomorrow at 9:00", until: morning(1) },
    { label: "In 4 hours", until: now.getTime() + 4 * 60 * 60 * 1000 },
    { label: toMonday === 1 ? "In a week" : "Monday at 9:00", until: morning(toMonday === 1 ? 7 : toMonday) },
  ];
}

const box = "rounded-lg border border-neutral-700 bg-neutral-950 p-3.5 outline-none!";

/** The one confirmation between a shortcut and a change. */
export default function QuickDecision({
  subjectKey,
  asking,
  onVerdict,
  onLater,
  onCancel,
}: {
  subjectKey: string;
  asking: Asking;
  onVerdict: (verdict: QuickVerdict, title: string) => void;
  onLater: (until: number, label: string) => void;
  onCancel: () => void;
}) {
  // Focus comes along, so Escape cancels at once and Enter can't press
  // whatever was behind this. "Remind me" puts it on its first choice.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asking !== "later") ref.current?.focus();
  }, [asking]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="Confirm"
      className={box}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onCancel();
      }}
    >
      {asking === "later" ? (
        <Later onLater={onLater} onCancel={onCancel} />
      ) : (
        <Confirm key={asking} subjectKey={subjectKey} verdict={asking} onVerdict={onVerdict} onCancel={onCancel} />
      )}
    </div>
  );
}

function Later({ onLater, onCancel }: { onLater: (until: number, label: string) => void; onCancel: () => void }) {
  const [options] = useState(() => laterOptions());
  return (
    <>
      <p className="text-[15px] font-medium text-neutral-50">Remind me</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((o, i) => (
          <button key={o.label} type="button" autoFocus={i === 0} className={quietButton} onClick={() => onLater(o.until, o.label)}>
            {o.label}
          </button>
        ))}
        <button type="button" className={quietButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="mt-2.5 text-xs text-neutral-500">It comes back sooner if anything new is detected. Nothing changes in Falcon.</p>
    </>
  );
}

function Confirm({
  subjectKey,
  verdict,
  onVerdict,
  onCancel,
}: {
  subjectKey: string;
  verdict: QuickVerdict;
  onVerdict: (verdict: QuickVerdict, title: string) => void;
  onCancel: () => void;
}) {
  const [preview, setPreview] = useState<VerdictPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const confirm = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    postJson<VerdictPreview>("/api/inbox/verdict", { subject_key: subjectKey, verdict })
      .then((p) => live && setPreview(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [subjectKey, verdict, attempt]);
  useEffect(() => {
    if (preview) confirm.current?.focus();
  }, [preview]);

  const send = async () => {
    if (!preview || busy) return;
    setBusy(true);
    try {
      await postJson("/api/inbox/verdict", { subject_key: subjectKey, verdict, hash: preview.hash });
      onVerdict(verdict, preview.title);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  if (error) {
    return (
      <>
        <p role="alert" className="text-sm text-amber-300">{error}</p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            autoFocus
            className={quietButton}
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            Check again
          </button>
          <button type="button" className={quietButton} onClick={onCancel}>Cancel</button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="text-[15px] font-medium text-neutral-50" aria-live="polite">
        {preview ? `${preview.title}?` : "Checking what would change…"}
      </p>
      {preview && (
        <div className="mt-1.5 space-y-1 text-sm text-neutral-400">
          <p className="text-neutral-300">
            {VERDICT_LABEL[verdict]} means: {VERDICT_MEANING[verdict].charAt(0).toLowerCase() + VERDICT_MEANING[verdict].slice(1)}
          </p>
          <p>{preview.impact}</p>
          <p>To undo: {preview.undo.charAt(0).toLowerCase() + preview.undo.slice(1)}</p>
          {preview.omitted > 0 && (
            <p className="text-amber-300">
              {plural(preview.omitted, "more open detection")} here {preview.omitted === 1 ? "isn't" : "aren't"} included and will stay on this list.
            </p>
          )}
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button ref={confirm} type="button" className={primaryButton} disabled={!preview || busy} onClick={() => void send()}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {verdict === "false_positive" ? "Close in Falcon" : "Mark in Falcon"}
        </button>
        <button type="button" className={quietButton} onClick={onCancel}>Cancel</button>
      </div>
    </>
  );
}
