"use client";

// A host's open detections over time. Drag across a burst or tick a kind, then
// give just those a verdict. The verdict always goes through a list of what it
// covers and one confirmation.

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowLeft, Check, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { WINDOW_DAYS } from "@/lib/queue/open";
import { toBuckets, toBursts, type Bucket, type TimelineItem, type TimelineView } from "@/lib/investigations/timeline";
import type { ChoicePreview, InvestigationDetail, QuickVerdict } from "@/lib/investigations/types";
import SnackPanel from "../SnackPanel";
import { smallButton } from "../ui";
import { GroupList } from "./Matching";
import { VERDICT_LABEL, VERDICT_MEANING, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

const ENDPOINT = "/api/hosts/timeline";
const DAY = 86_400_000;

/** Bottom of the stack first. Decided ones sit on top, out of the way. */
const BANDS: Array<{ label: string; fill: string; is: (d: TimelineItem) => boolean }> = [
  { label: "Critical and high", fill: "bg-red-500", is: (d) => !d.decided && d.severity >= 60 },
  { label: "Medium and low", fill: "bg-amber-500", is: (d) => !d.decided && d.severity < 60 },
  { label: "Already decided", fill: "bg-neutral-700", is: (d) => d.decided },
];

export function TimelinePanel({ host, onClose, onDone }: { host: { aid: string; name: string } | null; onClose: () => void; onDone: () => void }) {
  return (
    <SnackPanel open={host !== null} onClose={onClose} title="Decide by time or kind" subtitle={host?.name} width="xl">
      {host && <Timeline key={host.aid} aid={host.aid} onDone={onDone} />}
    </SnackPanel>
  );
}

type Span = { from: number; to: number };
type Step = { at: "choose" } | { at: "confirm"; preview: ChoicePreview } | { at: "sent"; id: string; title: string };

function Timeline({ aid, onDone }: { aid: string; onDone: () => void }) {
  const [view, setView] = useState<TimelineView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [span, setSpan] = useState<Span | null>(null);
  const [kinds, setKinds] = useState<Set<number>>(new Set());
  const [zoom, setZoom] = useState<Span | null>(null);
  const [step, setStep] = useState<Step>({ at: "choose" });
  const [checking, setChecking] = useState<QuickVerdict | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setView(null);
    setError(null);
    setSpan(null);
    setKinds(new Set());
    setZoom(null);
    setStep({ at: "choose" });
    postJson<TimelineView>(ENDPOINT, { aid })
      .then((v) => live && setView(v))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [aid, attempt]);
  const reload = () => setAttempt((n) => n + 1);

  if (!view) {
    return error ? (
      <div role="alert">
        <p className="text-sm text-amber-300">{error}</p>
        <button type="button" className={`${quietButton} mt-3`} onClick={reload}>Try again</button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 text-sm text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Reading this host&apos;s open detections…
      </p>
    );
  }
  if (step.at === "sent") return <Sent id={step.id} title={step.title} onDone={onDone} onMore={reload} />;

  const undecided = view.items.filter((d) => !d.decided);
  if (undecided.length === 0) {
    return (
      <p className="text-sm text-neutral-300">
        {view.items.length ? "Every open detection here already has a verdict." : "Nothing is open on this host."}
      </p>
    );
  }
  const inSpan = (d: TimelineItem) => !span || (d.at >= span.from && d.at <= span.to);
  const inKinds = (d: TimelineItem) => kinds.size === 0 || kinds.has(d.kind);
  const older = undecided.filter((d) => Date.now() - d.at > WINDOW_DAYS * DAY).length;
  const near = zoom ? view.items.filter((d) => d.at >= zoom.from && d.at <= zoom.to) : view.items;
  const chosen = span || kinds.size ? undecided.filter((d) => inSpan(d) && inKinds(d)) : [];

  const ask = async (verdict: QuickVerdict) => {
    setChecking(verdict);
    setError(null);
    try {
      const times = undecided.map((d) => d.at);
      const whole = { from: times.reduce((a, b) => Math.min(a, b)), to: times.reduce((a, b) => Math.max(a, b)) };
      const preview = await postJson<ChoicePreview>(ENDPOINT, {
        token: view.token,
        verdict,
        ...(span ?? whole),
        kinds: [...new Set(chosen.map((d) => d.kind))],
      });
      setStep({ at: "confirm", preview });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(null);
    }
  };

  if (step.at === "confirm") {
    return <Confirm preview={step.preview} onBack={() => setStep({ at: "choose" })} onSent={(id, title) => setStep({ at: "sent", id, title })} />;
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-neutral-400">
        {plural(undecided.length, "open detection")} without a verdict{view.partial ? ", from the newest on this host" : ""}{older > 0 && `, ${older === undecided.length ? "all" : older.toLocaleString()} of them older than the ${WINDOW_DAYS} days Today covers`}. Drag across the chart, or pick a burst or a kind.
      </p>
      <div>
        <Chart key={zoom?.from} items={near} shows={inKinds} span={span} onSpan={setSpan} />
        {(zoom || (span && near.filter((d) => inSpan(d)).length > 1)) && (
          <div className="mt-3 flex gap-2">
            {span && (!zoom || span.from > zoom.from || span.to < zoom.to) && near.some(inSpan) && (
              <button type="button" className={smallButton} onClick={() => setZoom(span)}>
                <ZoomIn className="h-3.5 w-3.5" /> Zoom in
              </button>
            )}
            {zoom && (
              <button type="button" className={smallButton} onClick={() => setZoom(null)}>
                <ZoomOut className="h-3.5 w-3.5" /> Show everything
              </button>
            )}
          </div>
        )}
      </div>
      <Bursts items={undecided.filter(inKinds)} span={span} onSpan={setSpan} />
      <Kinds view={view} items={undecided.filter(inSpan)} picked={kinds} onPick={setKinds} />

      <div className="sticky -bottom-4 -mb-4 border-t border-neutral-800 bg-neutral-950 pb-6 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <p className="text-sm text-neutral-200" aria-live="polite">
            {chosen.length ? (
              <>
                <span className="font-medium text-neutral-50">{plural(chosen.length, "detection")}</span>
                {span && <span className="text-neutral-400"> · {spanLabel(span)}</span>}
              </>
            ) : span || kinds.size ? (
              "Nothing undecided there."
            ) : (
              <span className="text-neutral-500">Nothing chosen yet.</span>
            )}
          </p>
          {(span || kinds.size > 0) && (
            <button
              type="button"
              className="ml-auto px-1 text-sm text-neutral-400 underline underline-offset-4 hover:text-neutral-100"
              onClick={() => {
                setSpan(null);
                setKinds(new Set());
                setZoom(null);
              }}
            >
              Clear
            </button>
          )}
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            {(["false_positive", "true_positive"] as const).map((v) => (
              <button key={v} type="button" className={quietButton} disabled={chosen.length === 0 || checking !== null} onClick={() => void ask(v)}>
                {checking === v && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {VERDICT_LABEL[v]}…
              </button>
            ))}
          </div>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-amber-300">{error}</p>}
        <p className="mt-2 text-xs text-neutral-500">You see what it covers before anything changes.</p>
      </div>
    </div>
  );
}

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (t: number) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
/** A span in words, naming the day once when it is the same. */
const spanLabel = ({ from, to }: Span): string => {
  if (day(from) !== day(to)) return `${day(from)}, ${time(from)} to ${day(to)}, ${time(to)}`;
  return time(from) === time(to) ? `${day(from)}, ${time(from)}` : `${day(from)}, ${time(from)} to ${time(to)}`;
};

function Chart({ items, shows, span, onSpan }: { items: TimelineItem[]; shows: (d: TimelineItem) => boolean; span: Span | null; onSpan: (s: Span | null) => void }) {
  const [most] = useState(() => (window.matchMedia("(min-width: 40rem)").matches ? 48 : 24));
  const buckets = useMemo(
    () => toBuckets(items.map((d) => d.at), most, -new Date().getTimezoneOffset() * 60_000),
    [items, most],
  );
  const plot = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const counts = buckets.map((b) => {
    const here = items.filter((d) => d.at >= b.from && d.at <= b.to && shows(d));
    return BANDS.map((band) => here.filter(band.is).length);
  });
  const totals = counts.map((c) => c.reduce((a, b) => a + b, 0));
  const top = Math.max(1, ...totals);
  const long = buckets.length > 0 && buckets[0].to - buckets[0].from + 1 >= DAY;
  const label = (b: Bucket) => (long ? (b.to - b.from + 1 > DAY ? `${day(b.from)} to ${day(b.to)}` : day(b.from)) : spanLabel({ from: b.from, to: b.to + 1 }));
  const inside = (b: Bucket) => span !== null && b.from <= span.to && b.to >= span.from;
  const choose = (a: number, b: number) => onSpan({ from: buckets[Math.min(a, b)].from, to: buckets[Math.max(a, b)].to });

  const at = (e: PointerEvent) => {
    const box = plot.current!.getBoundingClientRect();
    return Math.max(0, Math.min(buckets.length - 1, Math.floor(((e.clientX - box.left) / box.width) * buckets.length)));
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const next = e.key === "Home" ? 0 : e.key === "End" ? buckets.length - 1 : Math.max(0, Math.min(buckets.length - 1, i + move));
    if (!move && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (e.shiftKey) {
      drag.current ??= i;
      choose(drag.current, next);
    } else drag.current = null;
    setActive(next);
    plot.current?.querySelectorAll("button")[next]?.focus();
  };
  const tip = hover !== null && totals[hover] !== undefined ? hover : null;

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
        {BANDS.filter((_, i) => counts.some((c) => c[i] > 0)).map((b) => (
          <span key={b.label} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${b.fill}`} /> {b.label}
          </span>
        ))}
      </figcaption>
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex h-36 w-7 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-neutral-500">
          <span>{top.toLocaleString()}</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div
            ref={plot}
            role="group"
            aria-label="Detections over time. Arrow keys move, Shift with an arrow key chooses a span, Enter chooses one."
            className="flex h-36 cursor-crosshair touch-pan-y select-none border-y border-neutral-800"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const i = at(e);
              drag.current = i;
              e.currentTarget.setPointerCapture(e.pointerId);
              choose(i, i);
            }}
            onPointerMove={(e) => {
              const i = at(e);
              setHover(i);
              if (e.currentTarget.hasPointerCapture(e.pointerId) && drag.current !== null) choose(drag.current, i);
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onPointerLeave={() => setHover(null)}
          >
            {buckets.map((b, i) => (
              <button
                key={b.from}
                type="button"
                tabIndex={i === Math.min(active, buckets.length - 1) ? 0 : -1}
                aria-pressed={inside(b)}
                aria-label={`${label(b)}: ${BANDS.map((x, k) => counts[i][k] && `${counts[i][k]} ${x.label.toLowerCase()}`).filter(Boolean).join(", ") || "none"}`}
                onKeyDown={(e) => onKey(e, i)}
                onFocus={() => {
                  setActive(i);
                  setHover(i);
                }}
                onBlur={() => setHover(null)}
                // The pointer is handled by the plot. This is Enter and Space.
                onClick={(e) => e.detail === 0 && choose(i, i)}
                className={`flex h-full min-w-0 flex-1 cursor-crosshair flex-col-reverse items-center gap-0.5 px-px focus-visible:-outline-offset-2! ${inside(b) ? "bg-neutral-800/70" : hover === i ? "bg-neutral-900" : ""}`}
              >
                {BANDS.map(
                  (band, k) =>
                    counts[i][k] > 0 && (
                      <span
                        key={band.label}
                        style={{ height: `${(counts[i][k] / top) * 100}%` }}
                        className={`min-h-[3px] w-full max-w-6 shrink rounded-[2px] transition-opacity ${band.fill} ${span && !inside(b) ? "opacity-30" : ""}`}
                      />
                    ),
                )}
              </button>
            ))}
          </div>
          {tip !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 z-10 w-max max-w-56 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs shadow-lg"
              style={tip < buckets.length / 2 ? { left: `calc(${((tip + 1) / buckets.length) * 100}% + 6px)` } : { right: `calc(${(1 - tip / buckets.length) * 100}% + 6px)` }}
            >
              <p className="text-neutral-400">{label(buckets[tip])}</p>
              {totals[tip] === 0 && <p className="text-neutral-300">None</p>}
              {BANDS.map(
                (b, k) =>
                  counts[tip][k] > 0 && (
                    <p key={b.label} className="mt-0.5 flex items-center gap-1.5 text-neutral-400">
                      <span className={`h-0.5 w-3 ${b.fill}`} />
                      <span className="font-medium text-neutral-50">{counts[tip][k]}</span> {b.label.toLowerCase()}
                    </p>
                  ),
              )}
            </div>
          )}
          <div aria-hidden="true" className="mt-1.5 flex justify-between text-[11px] text-neutral-500">
            {buckets.length > 0 && (
              <>
                <span>{long ? day(buckets[0].from) : `${day(buckets[0].from)}, ${time(buckets[0].from)}`}</span>
                <span>{long ? day(buckets[buckets.length - 1].to) : `${day(buckets[buckets.length - 1].to)}, ${time(buckets[buckets.length - 1].to + 1)}`}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </figure>
  );
}

function Bursts({ items, span, onSpan }: { items: TimelineItem[]; span: Span | null; onSpan: (s: Span | null) => void }) {
  const bursts = useMemo(() => toBursts(items.map((d) => d.at)).slice(0, 5), [items]);
  if (bursts.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-[13px] text-neutral-500">Busiest bursts</h3>
      <div className="flex flex-wrap gap-2">
        {bursts.map((b) => {
          const on = span?.from === b.from && span.to === b.to;
          return (
            <button
              key={b.from}
              type="button"
              aria-pressed={on}
              onClick={() => onSpan(on ? null : { from: b.from, to: b.to })}
              className={`rounded-lg border px-3 py-1.5 text-left text-[13px] transition-colors ${on ? "border-neutral-400 bg-neutral-800/60 text-neutral-50" : "border-neutral-800 text-neutral-300 hover:border-neutral-600"}`}
            >
              <span className="font-medium text-neutral-50">{b.count}</span> · {spanLabel(b)}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Kinds({ view, items, picked, onPick }: { view: TimelineView; items: TimelineItem[]; picked: Set<number>; onPick: (s: Set<number>) => void }) {
  const [all, setAll] = useState(false);
  const counts = new Map<number, number>();
  for (const d of items) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
  const rows = view.kinds.map((k, i) => ({ k, i, n: counts.get(i) ?? 0 })).filter((r) => r.n > 0 || picked.has(r.i));
  const shown = all ? rows : rows.filter((r, n) => n < 8 || picked.has(r.i));
  const toggle = (i: number) => {
    const next = new Set(picked);
    if (!next.delete(i)) next.add(i);
    onPick(next);
  };
  return (
    <section>
      <h3 className="mb-2 text-[13px] text-neutral-500">Kinds{picked.size === 0 && ". None ticked means all of them"}</h3>
      <ul className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
        {shown.map(({ k, i, n }) => (
          <li key={i}>
            <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-neutral-900/50">
              <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" />
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${severityBar(k.severity)}`} />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm text-neutral-100">
                  {k.name} <span className="text-neutral-500">×{n}</span>
                </span>
                {k.meaning && <span className="block text-xs leading-relaxed text-neutral-400">{k.meaning}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <button type="button" className={`${quietButton} mt-2.5`} onClick={() => setAll(true)}>Show {plural(rows.length - shown.length, "more kind")}</button>
      )}
    </section>
  );
}

function Confirm({ preview, onBack, onSent }: { preview: ChoicePreview; onBack: () => void; onSent: (id: string, title: string) => void }) {
  const fp = preview.verdict === "false_positive";
  // Closing needs each activity to be recognised, so those start unticked.
  const [picked, setPicked] = useState<Set<number>>(() => new Set(fp ? [] : preview.groups.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const rows = preview.groups.map((g, i) => ({ g, i }));
  const count = rows.reduce((n, r) => n + (picked.has(r.i) ? r.g.items.length : 0), 0);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson<{ id: string }>(ENDPOINT, { hash: preview.hash, picks: [...picked] });
      onSent(r.id, fp ? `Closing ${plural(count, "detection")} as false positive` : `Marking ${plural(count, "detection")} true positive`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <div>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-neutral-400 hover:text-neutral-100">
        <ArrowLeft className="h-4 w-4" /> Change what&apos;s chosen
      </button>
      <h3 ref={heading} tabIndex={-1} className="mt-4 text-[15px] font-medium text-neutral-50 outline-none!">
        {!preview.hash ? "None of these can be closed here" : fp ? "Tick what you know is harmless" : preview.groups.length === 1 ? "One activity to mark" : `${preview.groups.length} different activities to mark`}
      </h3>
      <p className="mt-1 text-sm text-neutral-400">
        {VERDICT_LABEL[preview.verdict]} means: {VERDICT_MEANING[preview.verdict].charAt(0).toLowerCase() + VERDICT_MEANING[preview.verdict].slice(1)}
        {!fp && preview.hash && " Untick anything that doesn't belong."}
      </p>
      {rows.length > 0 && (
        <GroupList
          rows={rows}
          picked={picked}
          onToggle={(i) =>
            setPicked((p) => {
              const n = new Set(p);
              if (!n.delete(i)) n.add(i);
              return n;
            })
          }
        />
      )}
      {preview.left > 0 && (
        <p className="mt-3 text-sm text-neutral-400">
          {plural(preview.left, "chosen detection")} can&apos;t be closed from here, because the command is missing, too long to show in full, or was marked a real threat before.
        </p>
      )}
      {preview.partial && <p className="mt-1 text-sm text-amber-300">You chose more than one confirmation can cover. Decide these, then come back for the rest.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
      {preview.hash && (
        <div className="sticky -bottom-4 -mb-4 mt-4 border-t border-neutral-800 bg-neutral-950 pb-6 pt-3">
          <button type="button" className={primaryButton} disabled={busy || count === 0} onClick={() => void send()}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {fp ? `Close${count ? ` ${count}` : ""} as false positive` : `Mark${count ? ` ${count}` : ""} true positive`}
          </button>
          <p className="mt-2 text-xs text-neutral-500">
            {preview.impact} To undo: {preview.undo.charAt(0).toLowerCase() + preview.undo.slice(1)}
          </p>
        </div>
      )}
    </div>
  );
}

/** Follows the update until Falcon has answered. */
function Sent({ id, title, onDone, onMore }: { id: string; title: string; onDone: () => void; onMore: () => void }) {
  const [plan, setPlan] = useState<InvestigationDetail["plan"]>(null);
  const read = useCallback(async () => {
    const r = await fetch(`/api/investigations/${id}`, { cache: "no-store" });
    if (r.ok) setPlan(((await r.json()) as { investigation: InvestigationDetail }).investigation.plan);
  }, [id]);
  const over = plan !== null && plan.status !== "executing" && plan.status !== "proposed";
  useEffect(() => {
    if (over) return;
    const t = window.setInterval(() => void read().catch(() => {}), 1500);
    return () => window.clearInterval(t);
  }, [over, read]);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (over) done.current();
  }, [over]);
  const good = plan?.status === "done";
  return (
    <div aria-live="polite">
      <p className="flex items-center gap-2 text-[15px] font-medium text-neutral-100">
        {!over ? <Loader2 className="h-4 w-4 animate-spin text-neutral-400" /> : good && <Check className="h-4 w-4 text-teal-400" />}
        {!over ? "Updating Falcon…" : good ? "Falcon is updated" : "It didn't finish"}
      </p>
      <p className={`mt-1 text-sm ${!over || good ? "text-neutral-400" : "text-amber-300"}`}>
        {over ? (plan?.results[0]?.detail ?? "Check Falcon for what took effect.") : `${title}.`}
      </p>
      {over && <button type="button" className={`${quietButton} mt-4`} onClick={onMore}>Decide more on this host</button>}
    </div>
  );
}
