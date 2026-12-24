"use client";

// How the numbers move: new detections per day, counted by Falcon, and the
// day's totals that Eyas records itself.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import type { RecordStatus } from "@/lib/posture/daily";
import { PANELS, change, toPoints, type Point, type Recorded } from "@/lib/posture/series";
import { SEVERITIES, toDays, type Day, type Hour } from "@/lib/scorecard/daily";
import { useKept } from "./kept";
import { ago, plural, postJson } from "./investigations/shared";
import { EmptyRow, NeedsAccess, Notice, Section, SkeletonRows, quietButton, smallButton } from "./ui";

const day = (t: number) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
const fullDay = (t: number) => new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const PERIODS = [30, 90] as const;

async function get<T>(url: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal });
  const j = (await r.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (!r.ok || !j || j.ok === false) throw new Error(j?.error ?? "This couldn't load.");
  return j;
}

function useLoad<T>(url: string) {
  const [got, setGot] = useState<{ url: string; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setError(null);
    get<T>(url, c.signal)
      .then((data) => setGot({ url, data }))
      .catch((e: unknown) => c.signal.aborted || setError(e instanceof Error ? e.message : String(e)));
    return () => c.abort();
  }, [url, again]);
  const reload = useCallback(() => setAgain((n) => n + 1), []);
  return { data: got?.url === url ? got.data : null, error, reload };
}

export default function Trends() {
  const [days, setDays] = useKept<number>("trend-days", () => 30);
  return (
    <>
      <DetectionsPerDay
        days={days}
        right={
          <div role="group" aria-label="Period" className="inline-flex rounded-lg border border-neutral-800 p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === days}
                onClick={() => setDays(p)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${p === days ? "bg-neutral-800 text-neutral-50" : "text-neutral-400 hover:text-neutral-100"}`}
              >
                {p} days
              </button>
            ))}
          </div>
        }
      />
      <DailyNumbers days={days} />
    </>
  );
}

function Retry({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Notice tone="error">
      {error}{" "}
      <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">Try again</button>
    </Notice>
  );
}

/** Arrow keys, Home and End move between the days of a chart. */
function step(e: KeyboardEvent, i: number, n: number): number | null {
  const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
  if (next === null) return null;
  e.preventDefault();
  return Math.max(0, Math.min(n - 1, next));
}

function Table({ open, head, rows, caption }: { open: string; head: string[]; rows: Array<[string, ...ReactNode[]]>; caption: string }) {
  return (
    <details className="group mt-3">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-[13px] text-neutral-400 hover:text-neutral-100 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" /> {open}
      </summary>
      <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-neutral-800">
        <table className="w-full text-[13px] tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-neutral-950 text-neutral-400">
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/70 text-neutral-200">
            {rows.map(([lead, ...cells]) => (
              <tr key={lead}>
                <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-normal text-neutral-300">{lead}</th>
                {cells.map((c, i) => (
                  <td key={i} className="px-3 py-1.5 text-right">{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---- detections per day ---------------------------------------------------

const BANDS = [
  { label: "Critical", fill: "bg-(--chart-critical)", of: (d: Day) => d.counts[0] },
  { label: "High", fill: "bg-(--chart-high)", of: (d: Day) => d.counts[1] },
  { label: "Medium and lower", fill: "bg-neutral-600", of: (d: Day) => d.counts[2] + d.counts[3] + d.counts[4] },
];

function DetectionsPerDay({ days, right }: { days: number; right: ReactNode }) {
  const { data, error, reload } = useLoad<{ hours?: Hour[]; scope_pending?: boolean }>(`/api/detections/daily?days=${days}`);
  const list = useMemo(() => (data?.hours ? toDays(data.hours, days) : null), [data, days]);
  const total = list?.reduce((n, d) => n + d.total, 0) ?? 0;
  const busiest = list?.reduce((a, d) => (d.total > a.total ? d : a));
  return (
    <Section title="New detections each day" hint="Endpoint detections by the day Falcon made them, whatever became of them since." right={right}>
      {error ? (
        <Retry error={error} onRetry={reload} />
      ) : data?.scope_pending ? (
        <NeedsAccess what="Alerts: read" />
      ) : !list ? (
        <SkeletonRows rows={1} className="h-64" />
      ) : total === 0 ? (
        <EmptyRow>No new detections in the last {days} days.</EmptyRow>
      ) : (
        <div className="rounded-xl border border-neutral-800 p-4 sm:p-5">
          <p className="mb-4 text-sm text-neutral-300">
            <span className="text-2xl font-semibold tracking-tight text-neutral-50">{total.toLocaleString()}</span> in {days} days
            {busiest && <span className="text-neutral-500"> · busiest on {fullDay(busiest.at)} with {busiest.total.toLocaleString()}</span>}
          </p>
          <Bars list={list} />
          <Table
            open="Show as a table"
            caption="New detections each day by severity"
            head={["Day", ...SEVERITIES, "Total"]}
            rows={[...list].reverse().map((d) => [fullDay(d.at), ...d.counts.map((n) => n.toLocaleString()), d.total.toLocaleString()])}
          />
        </div>
      )}
    </Section>
  );
}

function Bars({ list }: { list: Day[] }) {
  const [at, setAt] = useState<number | null>(null);
  const [stop, setStop] = useState(list.length - 1);
  const top = Math.max(1, ...list.map((d) => d.total));
  const tip = at !== null && list[at] ? at : null;
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-400">
        {BANDS.map((b) => (
          <span key={b.label} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${b.fill}`} /> {b.label}
          </span>
        ))}
      </figcaption>
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex h-44 shrink-0 flex-col justify-between text-right text-[11px] leading-none tabular-nums text-neutral-500">
          <span>{top.toLocaleString()}</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div role="group" aria-label="New detections each day. Arrow keys move between days." className="flex h-44 border-y border-neutral-800" onPointerLeave={() => setAt(null)}>
            {list.map((d, i) => (
              <button
                key={d.at}
                type="button"
                tabIndex={i === Math.min(stop, list.length - 1) ? 0 : -1}
                aria-label={`${fullDay(d.at)}: ${d.total ? SEVERITIES.map((s, k) => d.counts[k] && `${d.counts[k]} ${s.toLowerCase()}`).filter(Boolean).join(", ") : "none"}`}
                onPointerEnter={() => setAt(i)}
                onPointerDown={() => setAt(i)}
                onFocus={() => {
                  setAt(i);
                  setStop(i);
                }}
                onBlur={() => setAt(null)}
                onKeyDown={(e) => {
                  const next = step(e, i, list.length);
                  if (next !== null) (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}
                className={`flex h-full min-w-0 flex-1 cursor-default flex-col-reverse items-center gap-0.5 ${list.length > 31 ? "px-[0.5px] sm:px-px" : "px-px"} focus-visible:-outline-offset-2! ${tip === i ? "bg-neutral-900" : ""}`}
              >
                {BANDS.map(
                  (b) =>
                    b.of(d) > 0 && <span key={b.label} style={{ height: `${(b.of(d) / top) * 100}%` }} className={`min-h-[2px] w-full max-w-6 shrink rounded-[2px] ${b.fill}`} />,
                )}
              </button>
            ))}
          </div>
          {tip !== null && (
            <Tip at={tip} of={list.length}>
              <p className="text-neutral-400">{fullDay(list[tip].at)}</p>
              {list[tip].total === 0 ? (
                <p className="text-neutral-300">None</p>
              ) : (
                SEVERITIES.map((s, k) => list[tip].counts[k] > 0 && (
                  <p key={s} className="mt-0.5 text-neutral-400">
                    <span className="font-medium text-neutral-50">{list[tip].counts[k].toLocaleString()}</span> {s.toLowerCase()}
                  </p>
                ))
              )}
            </Tip>
          )}
          <Ends from={list[0].at} to={list[list.length - 1].at} />
        </div>
      </div>
    </figure>
  );
}

const Tip = ({ at, of, children }: { at: number; of: number; children: ReactNode }) => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute top-1 z-10 w-max max-w-52 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs shadow-lg"
    style={at < of / 2 ? { left: `calc(${((at + 1) / of) * 100}% + 6px)` } : { right: `calc(${(1 - at / of) * 100}% + 6px)` }}
  >
    {children}
  </div>
);

const Ends = ({ from, to }: { from: number; to: number }) => (
  <div aria-hidden="true" className="mt-1.5 flex justify-between text-[11px] text-neutral-500">
    <span>{day(from)}</span>
    {from !== to && <span>{day(to) === day(Date.now()) ? "Today" : day(to)}</span>}
  </div>
);

// ---- the daily record -----------------------------------------------------

function DailyNumbers({ days }: { days: number }) {
  const { data, error, reload } = useLoad<{ records: Recorded[]; status: RecordStatus }>(`/api/posture/record?days=${days}`);
  const [status, setStatus] = useState<RecordStatus | null>(null);
  const [busy, setBusy] = useState<"now" | "daily" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (data) setStatus(data.status);
  }, [data]);

  async function send(kind: "now" | "daily", body: object) {
    setBusy(kind);
    setProblem(null);
    try {
      setStatus((await postJson<{ status: RecordStatus }>("/api/posture/record", body)).status);
      if (kind === "now") reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const series = useMemo(() => (data ? PANELS.map((p) => ({ panel: p, points: toPoints(data.records, p.read, days) })) : []), [data, days]);
  const shown = series.filter((s) => s.points.length > 0);
  const doneToday = status?.lastAt != null && new Date(status.lastAt).toDateString() === new Date().toDateString();
  const spanDays = Math.max(0, ...shown.map((s) => s.points.length));

  return (
    <Section
      title="Where things stand"
      hint={shown.length > 0 ? "Recorded once a day. Lower is better for all of these." : undefined}
      right={
        status && (
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-neutral-300">
            <input
              type="checkbox"
              role="switch"
              checked={status.daily}
              disabled={busy !== null}
              onChange={(e) => void send("daily", { daily: e.target.checked })}
              className="h-4 w-4 accent-brand-600"
            />
            Record every day
          </label>
        )
      }
    >
      {error ? (
        <Retry error={error} onRetry={reload} />
      ) : !data || !status ? (
        <SkeletonRows rows={2} className="h-32" />
      ) : (
        <>
          {shown.length === 0 ? (
            <EmptyRow>
              <p className="text-neutral-200">Nothing is recorded yet.</p>
              <p className="mx-auto mt-1 max-w-xl">
                Falcon only shows today&apos;s totals, so Eyas has to write them down to show how they move.{" "}
                {status.daily ? "It does that once a day while it's running, starting today." : "Daily recording is off."} It reads counts only, uses no Claude credit, and keeps them on this machine.
              </p>
              <RecordButton busy={busy === "now" || status.running} disabled={!status.ready || busy !== null} onClick={() => void send("now", { now: true })} main />
            </EmptyRow>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map(({ panel, points }) => (
                  <PanelCard key={panel.key} label={panel.label} hint={panel.hint} href={panel.href} points={points} />
                ))}
              </div>
              {spanDays > 0 && (
                <Table
                  open="Show as a table"
                  caption="Recorded totals each day"
                  head={["Day", ...shown.map((s) => s.panel.label)]}
                  rows={toRows(shown.map((s) => s.points))}
                />
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-neutral-500">
                <span>
                  {status.lastAt ? `Last recorded ${ago(status.lastAt)}.` : ""} {!status.daily && "Daily recording is off, so later days will be missing."}
                </span>
                {!doneToday && <RecordButton busy={busy === "now" || status.running} disabled={!status.ready || busy !== null} onClick={() => void send("now", { now: true })} />}
              </div>
            </>
          )}
          {(problem ?? (doneToday ? null : status.error)) && (
            <div className="mt-3">
              <Notice>{problem ?? status.error}</Notice>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function RecordButton({ busy, disabled, onClick, main }: { busy: boolean; disabled: boolean; onClick: () => void; main?: boolean }) {
  return (
    <button type="button" className={main ? `${quietButton} mt-4` : smallButton} disabled={disabled || busy} onClick={onClick}>
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {busy ? "Counting in Falcon…" : "Record today now"}
    </button>
  );
}

/** Newest day first, with a dash where nothing was recorded. */
function toRows(all: Point[][]): Array<[string, ...ReactNode[]]> {
  const days = [...new Set(all.flat().filter((p) => p.value !== null).map((p) => p.at))].sort((a, b) => b - a);
  return days.map((at) => [fullDay(at), ...all.map((points) => points.find((p) => p.at === at)?.value?.toLocaleString() ?? "—")]);
}

function PanelCard({ label, hint, href, points }: { label: string; hint: string; href: string; points: Point[] }) {
  const c = change(points);
  if (!c) return null;
  const { last, first, delta } = c;
  const apart = Math.round((last.at - first.at) / 86_400_000);
  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/30 px-4 py-3.5">
      <Link href={href} className="text-[13px] text-neutral-300 underline-offset-4 hover:underline">{label}</Link>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-2xl font-semibold tracking-tight text-neutral-50">{last.value!.toLocaleString()}</span>
        {apart > 0 && (
          <span className={`text-[13px] ${delta < 0 ? "text-emerald-300" : delta > 0 ? "text-amber-300" : "text-neutral-500"}`}>
            {delta === 0 ? "No change" : `${Math.abs(delta).toLocaleString()} ${delta < 0 ? "fewer" : "more"}`} in {plural(apart, "day")}
          </span>
        )}
      </div>
      {apart > 0 ? <Line label={label} points={points} /> : <p className="mt-3 text-xs text-neutral-500">The line starts with tomorrow&apos;s record.</p>}
      <div className="mt-1 text-xs text-neutral-500">{hint}</div>
    </div>
  );
}

/** A line with gaps for the days nothing was recorded. */
function Line({ label, points }: { label: string; points: Point[] }) {
  const [at, setAt] = useState<number | null>(null);
  const known = points.map((p) => p.value).filter((v): v is number => v !== null);
  const max = Math.max(...known);
  const min = Math.min(...known);
  // Never zoomed in so far that a change of a few looks like a cliff.
  const low = max - min < max * 0.2 ? Math.max(0, Math.floor(max * 0.8)) : min === max ? 0 : min;
  const high = Math.max(max, low + 1);
  const x = (i: number) => (points.length === 1 ? 50 : (i / (points.length - 1)) * 100);
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100;
  const runs: Array<Array<[number, number]>> = [];
  points.forEach((p, i) => {
    if (p.value === null) return;
    if (i > 0 && points[i - 1].value !== null) runs[runs.length - 1].push([x(i), y(p.value)]);
    else runs.push([[x(i), y(p.value)]]);
  });
  const tip = at !== null && points[at] ? at : null;
  const move = (clientX: number, el: Element) => {
    const b = el.getBoundingClientRect();
    setAt(Math.max(0, Math.min(points.length - 1, Math.round(((clientX - b.left) / b.width) * (points.length - 1)))));
  };
  return (
    <div className="mt-3 flex gap-2">
      <div aria-hidden="true" className="flex h-16 shrink-0 flex-col justify-between text-right text-[11px] leading-none tabular-nums text-neutral-500">
        <span>{high.toLocaleString()}</span>
        <span>{low.toLocaleString()}</span>
      </div>
      <div className="relative min-w-0 flex-1">
        <div
          role="slider"
          tabIndex={0}
          aria-label={`${label} by day`}
          aria-valuemin={0}
          aria-valuemax={points.length - 1}
          aria-valuenow={tip ?? points.length - 1}
          aria-valuetext={`${fullDay(points[tip ?? points.length - 1].at)}: ${points[tip ?? points.length - 1].value?.toLocaleString() ?? "not recorded"}`}
          onPointerMove={(e) => move(e.clientX, e.currentTarget)}
          onPointerDown={(e) => move(e.clientX, e.currentTarget)}
          onPointerLeave={() => setAt(null)}
          onFocus={() => setAt((v) => v ?? points.length - 1)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const next = step(e, tip ?? points.length - 1, points.length);
            if (next !== null) setAt(next);
          }}
          className="relative h-16 touch-pan-y rounded border-b border-neutral-800"
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible text-sky-500">
            {runs.map((r) =>
              r.length > 1 ? (
                <polyline key={r[0][0]} points={r.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              ) : null,
            )}
          </svg>
          {/* A day on its own between gaps has no line, so it gets a dot. */}
          {runs.filter((r) => r.length === 1).map(([[px, py]]) => (
            <span key={px} className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500" style={{ left: `${px}%`, top: `${py}%` }} />
          ))}
          {tip !== null && (
            <>
              <span className="absolute inset-y-0 w-px bg-neutral-700" style={{ left: `${x(tip)}%` }} />
              {points[tip].value !== null && (
                <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500 ring-2 ring-neutral-950" style={{ left: `${x(tip)}%`, top: `${y(points[tip].value!)}%` }} />
              )}
            </>
          )}
        </div>
        {tip !== null && (
          <Tip at={tip} of={points.length}>
            <p className="text-neutral-400">{fullDay(points[tip].at)}</p>
            <p className="font-medium text-neutral-50">{points[tip].value?.toLocaleString() ?? "Not recorded"}</p>
          </Tip>
        )}
        <Ends from={points[0].at} to={points[points.length - 1].at} />
      </div>
    </div>
  );
}
