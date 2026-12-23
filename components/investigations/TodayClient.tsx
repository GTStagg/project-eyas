"use client";

// The first screen. The list says what needs a person, most urgent first; the
// pane beside it says why, so nobody has to start (and pay for) an
// investigation to find out what a row is about.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Loader2, RefreshCw, Search, Server, ShieldAlert, UserRound } from "lucide-react";
import type { InboxItem, QuickVerdict, TrackRecord } from "@/lib/investigations/types";
import { NEEDS_ATTENTION, canDecide, canWait, didntLand, isApplying, isUndecided, placeOf } from "@/lib/investigations/today";
import { useToast } from "../ToastProvider";
import { detectionsContext, hostContext } from "@/lib/ask";
import { useAskAbout } from "../ChatDock";
import SnackPanel from "../SnackPanel";
import { Key, useShortcuts } from "../Shortcuts";
import { keep, recall, useKept, useKeptScroll } from "../kept";
import { useLetters } from "../useLetters";
import { hostHref } from "@/lib/hosts/host-ref";
import { WINDOW_DAYS, windowStart } from "@/lib/queue/open";
import { notify, notifyOn } from "../notify";
import type { Asking } from "./QuickDecision";
import { Notice, SkeletonRows } from "../ui";
import Matching from "./Matching";
import { TimelinePanel } from "./Timeline";
import TodayDetail from "./TodayDetail";
import { VerdictChip, ago, when, isRunning, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Payload = {
  env: string;
  items: InboxItem[];
  track: TrackRecord;
  contained: number;
  /** Every open detection, and how many are on hosts that aren't listed. */
  openTotal: number;
  elsewhere: number;
  sourceError: string | null;
  /** What each kind of detection means, by name. */
  meanings?: Record<string, string>;
};

const KIND_ICON = { host: Server, identity: UserRound, detection: ShieldAlert };
/** Each full refresh is a few Falcon searches, so keep them apart. */
const REFRESH_MS = 3 * 60_000;
const STALE_MS = 60_000;
const BACKGROUND = { "x-eyas-background": "1" };
const seenKey = (env: string) => `eyas-today-seen:${env}`;

/** Several detections on one host, and nothing else deciding them. */
const canSplit = (i: InboxItem) =>
  i.open && Boolean(i.subject.aid) && !isRunning(i.investigation) && !isApplying(i) && !isUndecided(i) && (i.subject.undecided ?? i.subject.detections.filter((d) => !d.recorded).length) > 1;

/** `limit`: rows shown until the rest is asked for with `more`. */
type Section = { id: string; title: string; folded?: boolean; limit?: number; more?: string; recent?: number; items: InboxItem[] };

function toSections(items: InboxItem[]): Section[] {
  const by = (id: string) => items.filter((i) => placeOf(i) === id);
  // Old ones pile up when nobody closes them, and mustn't bury today's work.
  const start = Date.parse(windowStart());
  const cleanup = by("cleanup");
  const recent = cleanup.filter((i) => Date.parse(i.subject.newestAt ?? "") >= start);
  const older = cleanup.filter((i) => !recent.includes(i));
  return [
    { id: "decide", title: "Ready for your decision", items: by("decide") },
    { id: "running", title: "Being investigated", items: by("running") },
    {
      id: "cleanup",
      title: "Confirmed, still to clean up",
      limit: Math.min(5, recent.length),
      more: recent.length <= 5 ? `older than ${WINDOW_DAYS} days` : "more",
      recent: recent.length,
      items: [...recent, ...older],
    },
    { id: "open", title: "Needs a look", items: by("open") },
    { id: "low", title: "Low priority", folded: true, items: by("low") },
    { id: "later", title: "Reminders", folded: true, items: by("later") },
    { id: "done", title: "Decided", folded: true, items: by("done") },
  ].filter((s) => s.items.length > 0);
}

function summary(sections: Section[]): string {
  const n = (id: string) => sections.find((s) => s.id === id)?.items ?? [];
  const decide = n("decide").length;
  const open = n("open");
  if (decide) return `${plural(decide, "investigation")} ${decide === 1 ? "is" : "are"} ready for your decision.`;
  const cleanup = n("cleanup");
  const recent = sections.find((s) => s.id === "cleanup")?.recent ?? 0;
  if (recent) {
    const first = recent === 1 ? `${cleanup[0].subject.title} has a confirmed threat to clean up.` : `${recent} things have a confirmed threat to clean up.`;
    return open.length ? `${first} ${open.length === 1 ? `${open[0].subject.title} needs` : `${open.length} others need`} a look.` : first;
  }
  if (open.length === 1) return `${open[0].subject.title} needs a look.`;
  if (open.length) return `${open.length} things need a look. Start with ${open[0].subject.title}.`;
  if (n("running").length) return "Investigations are running. They keep going if you leave this page.";
  if (cleanup.length) return `Nothing new. ${plural(cleanup.length, "older confirmed threat")} ${cleanup.length === 1 ? "is" : "are"} still open.`;
  if (n("later").length && !n("low").length) return "Nothing needs you until your next reminder.";
  if (n("low").length) return "Nothing urgent. Only low-priority detections are open.";
  return "Nothing needs you right now.";
}

export default function TodayClient({ irEnabled }: { irEnabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(() => recall<Payload>("today:data") ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useKept("today:query", () => "");
  const [picked, setPicked] = useKept<string | null>("today:picked", () => null);
  const [drawer, setDrawer] = useState(false);
  const [matching, setMatching] = useState<{ id: string; title: string } | null>(null);
  const [timeline, setTimeline] = useState<{ aid: string; name: string } | null>(null);
  const [asking, setAsking] = useState<{ key: string; what: Asking } | null>(null);
  /** When this list was last looked at, before now. */
  const [since, setSince] = useState<number | null>(null);
  const [unfolded, setUnfolded] = useKept<Set<string>>("today:unfolded", () => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const showShortcuts = useShortcuts();

  const loadedAt = useRef(0);
  const dataRef = useRef<Payload | null>(null);
  const askingRef = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    dataRef.current = data;
    askingRef.current = asking !== null;
  }, [data, asking]);

  // `quiet` is the background refresh: no spinner, and a failure keeps what's
  // on screen.
  const load = useCallback(
    async (quiet = false) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (!quiet) setLoading(true);
      try {
        const r = await fetch("/api/inbox", { cache: "no-store", headers: quiet ? BACKGROUND : undefined });
        if (!r.ok) throw new Error("Open detections couldn't load. Try again.");
        const next = (await r.json()) as Payload;
        // Nothing moves under someone who is about to confirm.
        if (askingRef.current || (quiet && next.sourceError)) return;
        const before = dataRef.current;
        if (quiet && before && before.env === next.env) {
          // Detected since the last look, not just unseen: deciding some of a
          // host's detections brings older ones into the list.
          const newest = Math.max(0, ...before.items.map((i) => Date.parse(i.subject.newestAt ?? "") || 0));
          const fresh = next.items.filter(
            (i) => i.open && !i.snoozedUntil && i.subject.severity >= NEEDS_ATTENTION && Date.parse(i.subject.newestAt ?? "") > newest,
          ).length;
          if (fresh) notify("today", fresh === 1 ? "Something new needs a look." : `${fresh} new things need a look.`, () => router.push("/inbox"));
        }
        setData(next);
        setError(null);
        loadedAt.current = Date.now();
      } catch (e) {
        if (!quiet) setError(e instanceof Error ? e.message : String(e));
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [router],
  );

  // Coming back: what was here is on screen already, so catch up behind it.
  useKeptScroll("today", data !== null);
  useEffect(() => {
    if (data) keep("today:data", data);
  }, [data]);
  const [returned] = useState(data !== null);
  useEffect(() => {
    if (returned) void refreshLocal().catch(() => {});
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // Keep the list current while it's on screen, and in the background only for
  // someone who asked to be notified.
  useEffect(() => {
    const due = (age: number) => loadedAt.current > 0 && Date.now() - loadedAt.current >= age;
    const t = window.setInterval(() => {
      if (due(REFRESH_MS) && (document.visibilityState === "visible" || notifyOn())) void load(true);
    }, 30_000);
    const onShow = () => {
      if (document.visibilityState === "visible" && due(STALE_MS)) void load(true);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load]);

  // "New since you last looked": read when the list comes up, written when it
  // goes away.
  const env = data?.env;
  useEffect(() => {
    if (!env) return;
    const read = () => {
      const at = Number(localStorage.getItem(seenKey(env)));
      setSince(at > 0 ? at : null);
    };
    const leave = () => localStorage.setItem(seenKey(env), String(Date.now()));
    const onVisibility = () => (document.visibilityState === "visible" ? read() : leave());
    try {
      read();
      document.addEventListener("visibilitychange", onVisibility);
    } catch {
      return;
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      leave();
    };
  }, [env]);

  // While something runs, refresh only the stored investigations.
  const refreshLocal = useCallback(async () => {
    const r = await fetch("/api/inbox?local=1", { cache: "no-store" });
    if (!r.ok) return;
    const j = (await r.json()) as Payload;
    setData((prev) => {
      if (!prev) return j;
      const latest = new Map(j.items.map((i) => [i.subject.key, i.investigation]));
      return {
        ...prev,
        track: j.track,
        items: prev.items.map((i) => {
          const next = latest.get(i.subject.key) ?? i.investigation;
          // A threat confirmed since the list loaded is still open.
          const confirming = next?.decision === "true_positive" && next.updatedAt !== i.investigation?.updatedAt && (next.recorded || next.planStatus === "executing");
          return {
            ...i,
            investigation: next,
            ...(next?.id === i.investigation?.id ? {} : { newSince: 0, leftover: false }),
            ...(confirming && { subject: { ...i.subject, confirmed: Math.max(1, i.subject.confirmed ?? 0) } }),
          };
        }),
      };
    });
  }, []);

  const anyRunning = data?.items.some((i) => isRunning(i.investigation)) ?? false;
  const anyApplying = data?.items.some(isApplying) ?? false;
  useEffect(() => {
    if (!anyRunning && !anyApplying) return;
    const t = window.setInterval(() => void refreshLocal().catch(() => {}), 3000);
    return () => window.clearInterval(t);
  }, [anyRunning, anyApplying, refreshLocal]);

  // Say how a verdict landed once Falcon has been read back.
  const applying = useRef(new Set<string>());
  useEffect(() => {
    for (const i of data?.items ?? []) {
      const inv = i.investigation;
      if (!inv) continue;
      if (inv.planStatus === "executing") applying.current.add(inv.id);
      else if (applying.current.delete(inv.id)) {
        if (inv.planProblem) toast(`${i.subject.title}: ${inv.planProblem}`, { kind: "error", ttl: 0 });
        else {
          const { title, kind } = i.subject;
          toast(
            `Falcon is updated for ${title}.`,
            inv.recorded && kind === "host"
              ? { kind: "success", ttl: 12_000, action: { label: "Find more of the same", onClick: () => setMatching({ id: inv.id, title }) } }
              : { kind: "success" },
          );
          void load(true);
        }
      }
    }
  }, [data, toast, load]);

  const start = async (key: string, open: boolean) => {
    setStarting((s) => new Set(s).add(key));
    try {
      const { id } = await postJson<{ id: string }>("/api/investigations", { subject_key: key });
      if (open) router.push(`/investigations/${id}`);
      else await refreshLocal();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), { kind: "error" });
    } finally {
      setStarting((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      });
    }
  };

  const onMatched = useCallback(() => void load(true), [load]);

  const all = useMemo(() => toSections(data?.items ?? []), [data]);
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    const hit = (i: InboxItem) =>
      i.subject.title.toLowerCase().includes(q) ||
      i.subject.detections.some((d) => `${d.name} ${d.user ?? ""} ${d.technique ?? ""}`.toLowerCase().includes(q));
    return all.map((s) => ({ ...s, folded: false, limit: undefined, items: s.items.filter(hit) })).filter((s) => s.items.length > 0);
  }, [all, query]);

  const isOpen = (s: Section) => !s.folded || unfolded.has(s.id);
  const shownIn = (s: Section) => (s.limit !== undefined && !unfolded.has(`${s.id}:all`) ? s.items.slice(0, s.limit) : s.items);
  const visible = sections.filter(isOpen).flatMap(shownIn);
  const current = visible.find((i) => i.subject.key === picked) ?? visible[0] ?? null;
  const top = all.find((s) => s.id === "open")?.items.slice(0, 3) ?? [];
  const track = data?.track;

  const isNew = (i: InboxItem) => since !== null && i.open && Date.parse(i.subject.newestAt ?? "") > since;
  const fresh = all.filter((s) => s.id === "open" || s.id === "decide").flatMap((s) => s.items).filter(isNew);

  const subject = current?.subject;
  const ids = subject?.detections.map((d) => d.id) ?? [];
  useAskAbout(
    subject
      ? ((subject.kind === "host" && hostContext({ hostname: subject.hostname, aid: subject.aid, detectionIds: ids })) ||
          detectionsContext(subject.key, subject.title, ids))
      : null,
  );

  // Hold on to the row being read, so a refresh can't swap the pane.
  const currentKey = current?.subject.key ?? null;
  useEffect(() => {
    if (currentKey && picked !== currentKey) setPicked(currentKey);
  }, [currentKey, picked]);

  const focusRow = (key: string, preventScroll = false) =>
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`button[data-row="${CSS.escape(key)}"]`)?.focus({ preventScroll }));

  // Back on the row that was left, ready for the next key.
  useEffect(() => {
    if (returned && currentKey && document.activeElement === document.body) focusRow(currentKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Beside the list there may be no room for the details. */
  const paneShown = () => Boolean(paneRef.current?.offsetParent);
  /** Moves to a button in the details: the one asked for, or the main one. */
  const focusAction = (selector: string) => {
    const root = drawer ? document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-hidden="true"])') : paneRef.current;
    root?.querySelector<HTMLElement>(selector)?.focus();
  };

  /** Move on from a row that is about to leave the list. */
  const advance = (key: string) => {
    const at = visible.findIndex((i) => i.subject.key === key);
    const next = visible[at + 1] ?? visible[at - 1];
    setAsking(null);
    setPicked(next?.subject.key ?? null);
    if (!next) setDrawer(false);
    else if (!drawer) focusRow(next.subject.key);
  };

  const onVerdict = (key: string, verdict: QuickVerdict, title: string) => {
    toast(`${title}. Waiting for Falcon to confirm.`);
    // A real threat still needs a response, so stay on it.
    if (verdict === "false_positive") advance(key);
    else setAsking(null);
    void refreshLocal().catch(() => {});
  };

  const snooze = async (key: string, until: number | null) => {
    try {
      await postJson("/api/inbox/snooze", { subject_key: key, until });
      setData((prev) => prev && { ...prev, items: prev.items.map((i) => (i.subject.key === key ? { ...i, snoozedUntil: until } : i)) });
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), { kind: "error" });
      return false;
    }
  };
  const onLater = async (key: string, until: number, label: string) => {
    if (!(await snooze(key, until))) return;
    advance(key);
    toast(`Back ${label.charAt(0).toLowerCase() + label.slice(1)}.`, { ttl: 8000, action: { label: "Undo", onClick: () => void snooze(key, null) } });
  };

  const choose = (key: string) => {
    setAsking(null);
    setPicked(key);
    if (!paneShown()) setDrawer(true);
  };

  const move = (by: 1 | -1) => {
    const next = visible[visible.findIndex((i) => i.subject.key === currentKey) + by];
    if (!next) return;
    setAsking(null);
    setPicked(next.subject.key);
    if (!drawer) focusRow(next.subject.key);
  };

  // Arrow keys inside the list, letters anywhere on the page. A letter only
  // opens the confirmation; it never changes anything by itself.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const row = (e.target as HTMLElement).dataset.row;
    if (e.key === "Enter" && row && row === currentKey && paneShown()) {
      e.preventDefault();
      return focusAction("[data-act]");
    }
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !row) return;
    e.preventDefault();
    move(e.key === "ArrowDown" ? 1 : -1);
  };
  useLetters((key) => {
    if (!current) return false;
    if (key === "j" || key === "k") move(key === "j" ? 1 : -1);
    else if (key === "f" && canDecide(current)) setAsking({ key: current.subject.key, what: "false_positive" });
    else if (key === "t" && canDecide(current)) setAsking({ key: current.subject.key, what: "true_positive" });
    else if (key === "r" && canWait(current) && !current.snoozedUntil) setAsking({ key: current.subject.key, what: "later" });
    else if ((key === "f" || key === "t") && isUndecided(current)) {
      const { id } = current.investigation!;
      toast("Decide this one next to its evidence.", { action: { label: "Open it", onClick: () => router.push(`/investigations/${id}`) } });
    } else if (key === "i") focusAction("[data-start]");
    else if (key === "o") {
      const inv = current.investigation;
      const to = inv && inv.status !== "failed" && inv.status !== "stopped" ? `/investigations/${inv.id}` : hostHref(current.subject.hostname, current.subject.aid);
      if (to) router.push(to);
    } else return false;
    return true;
  }, drawer);

  const detail = current && (
    <TodayDetail
      key={current.subject.key}
      item={current}
      meanings={data?.meanings}
      irEnabled={irEnabled}
      busy={starting.has(current.subject.key)}
      onStart={() => void start(current.subject.key, true)}
      canDecide={canDecide(current)}
      canWait={canWait(current)}
      applying={isApplying(current)}
      asking={asking?.key === current.subject.key ? asking.what : null}
      onAsk={(what) => {
        setAsking(what && { key: current.subject.key, what });
        if (!what && !drawer) focusRow(current.subject.key);
      }}
      onVerdict={(v, title) => onVerdict(current.subject.key, v, title)}
      onLater={(until, label) => void onLater(current.subject.key, until, label)}
      onBringBack={() => void snooze(current.subject.key, null)}
      onMatching={() => {
        setDrawer(false);
        setMatching({ id: current.investigation!.id, title: current.subject.title });
      }}
      onTimeline={
        canSplit(current)
          ? () => {
              setDrawer(false);
              setTimeline({ aid: current.subject.aid!, name: current.subject.title });
            }
          : undefined
      }
    />
  );

  return (
    <div className="@container mx-auto w-full max-w-[84rem]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight text-white">Today</h1>
          <p className="mt-1.5 text-[15px] text-neutral-300" aria-live="polite">
            {data ? summary(all) : error ? "" : "Checking for open detections."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className={quietButton} onClick={() => void load()} disabled={loading} aria-label="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {top.length > 1 && !anyRunning && (
            <button
              type="button"
              className={quietButton}
              disabled={starting.size > 0}
              title="Starts one read-only investigation for each. Each uses Claude credit."
              onClick={() => void Promise.all(top.map((i) => start(i.subject.key, false)))}
            >
              Investigate top {top.length}
            </button>
          )}
        </div>
      </div>

      {data && !data.sourceError && (
        <ul className="mt-4 flex flex-wrap gap-2 text-[13px]">
          <Fact href="/queue" value={data.openTotal} label={data.openTotal === 1 ? "open detection" : "open detections"} />
          <Fact href="/hosts#contained" value={data.contained} label={data.contained === 1 ? "host isolated" : "hosts isolated"} />
          {fresh.length > 0 && (
            <li>
              <button
                type="button"
                onClick={() => {
                  choose(fresh[0].subject.key);
                  focusRow(fresh[0].subject.key);
                }}
                className="flex items-center gap-1.5 rounded-full border border-amber-800 px-3 py-1 text-amber-200 transition-colors hover:border-amber-600"
              >
                <span className="font-medium">{fresh.length}</span> new since you last looked
              </button>
            </li>
          )}
          {track && track.decided > 0 && (
            <li className="flex items-center px-1.5 text-neutral-500">
              You agreed with {track.agreed} of {plural(track.decided, "proposed verdict")}
              {track.missedThreats > 0 && (
                <span className="ml-1 text-amber-300">
                  ({plural(track.missedThreats, "real threat")} had been called a false positive)
                </span>
              )}
            </li>
          )}
        </ul>
      )}

      {(error || data?.sourceError) && (
        <div className="mt-4">
          <Notice>{error ?? `Open detections couldn't be loaded, so only saved investigations are shown. ${data?.sourceError}`}</Notice>
        </div>
      )}

      <div className="mt-6 gap-6 @min-[52rem]:grid @min-[52rem]:grid-cols-[minmax(0,1fr)_27rem]">
        <div ref={listRef} onKeyDown={onKeyDown}>
          {(data?.items.length ?? 0) > 6 && (
            <label className="mb-5 flex items-center gap-2.5 rounded-lg border border-neutral-800 px-3 focus-within:border-neutral-600">
              <Search className="h-4 w-4 text-neutral-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by host, person or detection"
                aria-label="Filter"
                className="w-full bg-transparent py-2 text-sm text-neutral-100 outline-none! placeholder:text-neutral-500"
              />
            </label>
          )}

          {!data && loading && <SkeletonRows rows={6} />}

          {data && sections.length === 0 && !data.sourceError && (
            <div className="rounded-xl border border-neutral-800 px-6 py-14 text-center">
              <p className="text-lg font-medium text-neutral-100">{query ? "Nothing matches that filter." : "You're all caught up."}</p>
              {!query && <p className="mt-1 text-sm text-neutral-400">New detections from the last 14 days show up here.</p>}
            </div>
          )}

          {sections.map((s) => {
            const open = isOpen(s);
            return (
              <section key={s.id} className="mb-6" aria-labelledby={`today-${s.id}`}>
                {s.folded ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() =>
                      setUnfolded((prev) => {
                        const n = new Set(prev);
                        if (!n.delete(s.id)) n.add(s.id);
                        return n;
                      })
                    }
                    className="mb-2 flex items-center gap-2 text-sm font-medium text-neutral-400 hover:text-neutral-100"
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
                    <span id={`today-${s.id}`}>{s.title}</span>
                    <span className="font-normal text-neutral-500">{s.items.length}</span>
                  </button>
                ) : (
                  <h2 id={`today-${s.id}`} className="mb-2 flex items-center gap-2 text-sm font-medium text-neutral-200">
                    {s.title}
                    <span className="font-normal text-neutral-500">{s.items.length}</span>
                  </h2>
                )}
                {open && shownIn(s).length > 0 && (
                  <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
                    {shownIn(s).map((i) => (
                      <Row
                        key={i.subject.key}
                        item={i}
                        selected={i === current}
                        fresh={isNew(i)}
                        busy={starting.has(i.subject.key)}
                        onPick={() => choose(i.subject.key)}
                      />
                    ))}
                  </ul>
                )}
                {open && shownIn(s).length < s.items.length && (
                  <button
                    type="button"
                    onClick={() => setUnfolded((prev) => new Set(prev).add(`${s.id}:all`))}
                    className="mt-2 text-sm text-neutral-400 underline underline-offset-4 hover:text-neutral-100"
                  >
                    Show {s.items.length - shownIn(s).length} {s.more}
                  </button>
                )}
              </section>
            );
          })}
          {(data?.elsewhere ?? 0) > 0 && !query && (
            <p className="mb-4 text-sm text-amber-300">
              {plural(data!.elsewhere, "more open detection")} {data!.elsewhere === 1 ? "is" : "are"} on hosts that didn&apos;t fit here. They show up as you work through these, or{" "}
              <Link href="/hosts" className="underline underline-offset-4 hover:text-amber-100">look up a host</Link>.
            </p>
          )}
          {visible.length > 1 && (
            <p className="hidden items-center gap-x-1.5 text-xs text-neutral-500 [@media(hover:hover)]:flex">
              <Key>J</Key> <Key>K</Key> move, <Key>Enter</Key> act on a row,
              <button type="button" onClick={showShortcuts} className="underline underline-offset-4 hover:text-neutral-200">all shortcuts</button>
            </p>
          )}
        </div>

        {/* Beside the list on wide screens, a drawer everywhere else. */}
        <aside ref={paneRef} aria-label="Details" className="hidden @min-[52rem]:block">
          {current ? (
            <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-900/40 p-5">{detail}</div>
          ) : !data && loading ? (
            <SkeletonRows rows={1} className="h-96" />
          ) : null}
        </aside>
      </div>

      <SnackPanel open={drawer && Boolean(current)} onClose={() => setDrawer(false)} title="Details">
        {detail}
      </SnackPanel>
      <SnackPanel open={Boolean(matching)} onClose={() => setMatching(null)} title="More of the same" subtitle={matching?.title}>
        {matching && <Matching key={matching.id} id={matching.id} expanded onDone={onMatched} />}
      </SnackPanel>
      <TimelinePanel host={timeline} onClose={() => setTimeline(null)} onDone={onMatched} />
    </div>
  );
}

function Fact({ href, value, label }: { href: string; value: number; label: string }) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-center gap-1.5 rounded-full border border-neutral-800 px-3 py-1 text-neutral-400 transition-colors hover:border-neutral-600 hover:text-neutral-100"
      >
        <span className="font-medium text-neutral-100">{value.toLocaleString()}</span>
        {label}
        <ArrowRight className="h-3 w-3" />
      </Link>
    </li>
  );
}

function Row({ item, selected, fresh, busy, onPick }: { item: InboxItem; selected: boolean; fresh: boolean; busy: boolean; onPick: () => void }) {
  const { subject, investigation: inv, newSince, leftover, related, snoozedUntil } = item;
  const Icon = KIND_ICON[subject.kind];
  const names = [...new Set(subject.detections.map((d) => d.name))];
  const line =
    inv?.status === "running"
      ? `${inv.phase}…`
      : didntLand(item)
        ? `Falcon wasn't updated. ${inv?.planProblem}`
        : inv?.status === "ready" && inv.headline
        ? inv.headline
        : `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;
  const count = subject.detections.length + subject.omitted;
  const chip = placeOf(item) === "cleanup" ? (
    <VerdictChip verdict="true_positive" />
  ) : inv?.decision ? (
    <VerdictChip verdict={inv.decision} />
  ) : inv?.status === "ready" && inv.verdict ? (
    <VerdictChip verdict={inv.verdict} prefix={inv.verdict === "inconclusive" ? undefined : "Likely"} />
  ) : null;
  return (
    <li>
      <button
        type="button"
        data-row={subject.key}
        aria-current={selected || undefined}
        onClick={onPick}
        className={`flex w-full min-w-0 items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-neutral-900/70 focus-visible:-outline-offset-2! ${
          selected ? "@min-[52rem]:bg-neutral-900" : ""
        }`}
      >
        <span className={`h-10 w-1 shrink-0 rounded-full ${severityBar(subject.severity)}`} />
        <Icon className="hidden h-[18px] w-[18px] shrink-0 text-neutral-500 sm:block" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2.5">
            <span className="truncate text-[15px] font-medium text-neutral-50">{subject.title}</span>
            {subject.contained && <span className="shrink-0 text-xs text-teal-300">Isolated</span>}
            {newSince > 0 ? (
              <span className="shrink-0 text-xs text-amber-300">{newSince} new</span>
            ) : (
              (fresh || (leftover && inv?.decision)) && <span className="shrink-0 text-xs text-amber-300">{fresh ? "New" : "More to decide"}</span>
            )}
          </span>
          {chip && <span className="my-1 block sm:hidden">{chip}</span>}
          <span className="mt-0.5 block truncate text-sm text-neutral-400">{line}</span>
          <span className="mt-0.5 block truncate text-xs text-neutral-500">
            {subject.severityName} · {plural(count, "detection")}
            {subject.newestAt ? ` · ${ago(subject.newestAt)}` : ""}
            {snoozedUntil ? ` · back ${when(snoozedUntil)}` : ""}
            {related && !related.builtIn ? ` · linked to ${related.others.length === 1 ? related.others[0].hostname : `${related.others.length} other hosts`}` : ""}
          </span>
        </span>
        {(busy || isRunning(inv) || isApplying(item)) && (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-neutral-400" aria-label={isApplying(item) ? "Updating Falcon" : "Investigating"} />
        )}
        {chip && <span className="hidden shrink-0 sm:block">{chip}</span>}
        <ChevronRight className="h-4 w-4 shrink-0 text-neutral-600" />
      </button>
    </li>
  );
}
