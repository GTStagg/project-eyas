"use client";

// The first screen. The list says what needs a person, most urgent first; the
// pane beside it says why, so nobody has to start (and pay for) an
// investigation to find out what a row is about.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Loader2, RefreshCw, Search, Server, ShieldAlert, UserRound } from "lucide-react";
import type { InboxItem, TrackRecord } from "@/lib/investigations/types";
import { useToast } from "../ToastProvider";
import SnackPanel from "../SnackPanel";
import { Notice, SkeletonRows } from "../ui";
import TodayDetail from "./TodayDetail";
import { VerdictChip, ago, isRunning, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Payload = { items: InboxItem[]; track: TrackRecord; contained: number; sourceError: string | null };

const KIND_ICON = { host: Server, identity: UserRound, detection: ShieldAlert };
/** Medium and up. Below this, rows are folded away until asked for. */
const NEEDS_ATTENTION = 40;

type Section = { id: string; title: string; folded?: boolean; items: InboxItem[] };

function toSections(items: InboxItem[]): Section[] {
  const inv = (i: InboxItem) => i.investigation;
  const undecided = (i: InboxItem) => inv(i)?.status === "ready" && !inv(i)?.decision;
  const settled = (i: InboxItem) => Boolean(inv(i)?.decision) && i.newSince === 0;
  const place = (i: InboxItem) =>
    isRunning(inv(i)) ? "running" : undecided(i) ? "decide" : settled(i) ? "done" : i.subject.severity >= NEEDS_ATTENTION ? "open" : "low";
  const by = (id: string) => items.filter((i) => place(i) === id);
  return [
    { id: "decide", title: "Ready for your decision", items: by("decide") },
    { id: "running", title: "Being investigated", items: by("running") },
    { id: "open", title: "Needs a look", items: by("open") },
    { id: "low", title: "Low priority", folded: true, items: by("low") },
    { id: "done", title: "Decided", folded: true, items: by("done") },
  ].filter((s) => s.items.length > 0);
}

function summary(sections: Section[]): string {
  const n = (id: string) => sections.find((s) => s.id === id)?.items ?? [];
  const decide = n("decide").length;
  const open = n("open");
  if (decide) return `${plural(decide, "investigation")} ${decide === 1 ? "is" : "are"} ready for your decision.`;
  if (open.length === 1) return `${open[0].subject.title} needs a look.`;
  if (open.length) return `${open.length} things need a look. Start with ${open[0].subject.title}.`;
  if (n("running").length) return "Investigations are running. They keep going if you leave this page.";
  if (n("low").length) return "Nothing urgent. Only low-priority detections are open.";
  return "Nothing needs you right now.";
}

export default function TodayClient({ irEnabled }: { irEnabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/inbox", { cache: "no-store" });
      if (!r.ok) throw new Error("Open detections couldn't load. Try again.");
      setData((await r.json()) as Payload);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
          return { ...i, investigation: next, newSince: next?.id === i.investigation?.id ? i.newSince : 0 };
        }),
      };
    });
  }, []);

  const anyRunning = data?.items.some((i) => isRunning(i.investigation)) ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const t = window.setInterval(() => void refreshLocal().catch(() => {}), 3000);
    return () => window.clearInterval(t);
  }, [anyRunning, refreshLocal]);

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

  const all = useMemo(() => toSections(data?.items ?? []), [data]);
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    const hit = (i: InboxItem) =>
      i.subject.title.toLowerCase().includes(q) ||
      i.subject.detections.some((d) => `${d.name} ${d.user ?? ""} ${d.technique ?? ""}`.toLowerCase().includes(q));
    return all.map((s) => ({ ...s, folded: false, items: s.items.filter(hit) })).filter((s) => s.items.length > 0);
  }, [all, query]);

  const isOpen = (s: Section) => !s.folded || unfolded.has(s.id);
  const visible = sections.filter(isOpen).flatMap((s) => s.items);
  const current = visible.find((i) => i.subject.key === picked) ?? visible[0] ?? null;
  const top = all.find((s) => s.id === "open")?.items.slice(0, 3) ?? [];
  const openCount = (data?.items ?? []).reduce((n, i) => n + i.subject.detections.length + i.subject.omitted, 0);
  const track = data?.track;

  const choose = (key: string) => {
    setPicked(key);
    if (!window.matchMedia("(min-width: 80rem)").matches) setDrawer(true);
  };

  // Up and down move through the rows, so the pane can be read one after another.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-row]") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (at < 0 || !next) return;
    e.preventDefault();
    next.focus();
    setPicked(next.dataset.row ?? null);
  };

  const detail = current && (
    <TodayDetail
      key={current.subject.key}
      item={current}
      irEnabled={irEnabled}
      busy={starting.has(current.subject.key)}
      onStart={() => void start(current.subject.key, true)}
    />
  );

  return (
    <div className="mx-auto w-full max-w-[84rem]">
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
          <Fact href="/queue" value={openCount} label={openCount === 1 ? "open detection" : "open detections"} />
          <Fact href="/hosts#contained" value={data.contained} label={data.contained === 1 ? "host isolated" : "hosts isolated"} />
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

      <div className="mt-6 gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_27rem]">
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
                {open && (
                  <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
                    {s.items.map((i) => (
                      <Row
                        key={i.subject.key}
                        item={i}
                        selected={i === current}
                        busy={starting.has(i.subject.key)}
                        onPick={() => choose(i.subject.key)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        {/* Beside the list on wide screens, a drawer everywhere else. */}
        <aside aria-label="Details" className="hidden xl:block">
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

function Row({ item, selected, busy, onPick }: { item: InboxItem; selected: boolean; busy: boolean; onPick: () => void }) {
  const { subject, investigation: inv, newSince, related } = item;
  const Icon = KIND_ICON[subject.kind];
  const names = [...new Set(subject.detections.map((d) => d.name))];
  const line =
    inv?.status === "running"
      ? `${inv.phase}…`
      : inv?.status === "ready" && inv.headline
        ? inv.headline
        : `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;
  const count = subject.detections.length + subject.omitted;
  return (
    <li>
      <button
        type="button"
        data-row={subject.key}
        aria-current={selected || undefined}
        onClick={onPick}
        className={`flex w-full min-w-0 items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-neutral-900/70 focus-visible:-outline-offset-2 ${
          selected ? "xl:bg-neutral-900" : ""
        }`}
      >
        <span className={`h-10 w-1 shrink-0 rounded-full ${severityBar(subject.severity)}`} />
        <Icon className="hidden h-[18px] w-[18px] shrink-0 text-neutral-500 sm:block" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2.5">
            <span className="truncate text-[15px] font-medium text-neutral-50">{subject.title}</span>
            {subject.contained && <span className="shrink-0 text-xs text-teal-300">Isolated</span>}
            {newSince > 0 && <span className="shrink-0 text-xs text-amber-300">{newSince} new</span>}
          </span>
          <span className="mt-0.5 block truncate text-sm text-neutral-400">{line}</span>
          <span className="mt-0.5 block truncate text-xs text-neutral-500">
            {subject.severityName} · {plural(count, "detection")}
            {subject.newestAt ? ` · ${ago(subject.newestAt)}` : ""}
            {related ? ` · linked to ${related.others.length === 1 ? related.others[0] : `${related.others.length} other hosts`}` : ""}
          </span>
        </span>
        {(busy || isRunning(inv)) && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-neutral-400" aria-label="Investigating" />}
        {inv?.decision ? (
          <VerdictChip verdict={inv.decision} />
        ) : inv?.status === "ready" && inv.verdict ? (
          <VerdictChip verdict={inv.verdict} prefix={inv.verdict === "inconclusive" ? undefined : "Likely"} />
        ) : null}
        <ChevronRight className="h-4 w-4 shrink-0 text-neutral-600" />
      </button>
    </li>
  );
}
