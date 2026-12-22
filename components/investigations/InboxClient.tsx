"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, RefreshCw, Search, Server, ShieldAlert, UserRound } from "lucide-react";
import type { InboxItem, TrackRecord } from "@/lib/investigations/types";
import { useToast } from "../ToastProvider";
import { VerdictChip, ago, isRunning, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Payload = { items: InboxItem[]; track: TrackRecord; sourceError: string | null };

const KIND_ICON = { host: Server, identity: UserRound, detection: ShieldAlert };

type Section = { id: string; title: string; hint: string; items: InboxItem[] };

function toSections(items: InboxItem[]): Section[] {
  const by = (f: (i: InboxItem) => boolean) => items.filter(f);
  const inv = (i: InboxItem) => i.investigation;
  const undecided = (i: InboxItem) => inv(i)?.status === "ready" && !inv(i)?.decision;
  const settled = (i: InboxItem) => Boolean(inv(i)?.decision) && i.newSince === 0 && !isRunning(inv(i));
  return [
    { id: "decide", title: "Needs your decision", hint: "Investigated, with a proposed verdict", items: by(undecided) },
    { id: "running", title: "Investigating", hint: "Keeps going if you leave this page", items: by((i) => isRunning(inv(i))) },
    {
      id: "open",
      title: "Not investigated",
      hint: "Highest priority first",
      items: by((i) => !undecided(i) && !settled(i) && !isRunning(inv(i))),
    },
    { id: "done", title: "Decided", hint: "", items: by(settled) },
  ].filter((s) => s.items.length > 0);
}

export default function InboxClient() {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/inbox", { cache: "no-store" });
      if (!r.ok) throw new Error("The inbox couldn't load.");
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

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = (data?.items ?? []).filter(
      (i) =>
        !q ||
        i.subject.title.toLowerCase().includes(q) ||
        i.subject.detections.some((d) => `${d.name} ${d.user ?? ""} ${d.technique ?? ""}`.toLowerCase().includes(q)),
    );
    return toSections(items);
  }, [data, query]);

  const top = sections.find((s) => s.id === "open")?.items.slice(0, 3) ?? [];
  const waiting = sections.find((s) => s.id === "decide")?.items.length ?? 0;
  const track = data?.track;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Inbox</h1>
          <p className="mt-1.5 text-[15px] text-neutral-400">
            {data
              ? waiting
                ? `${plural(waiting, "investigation")} ready for your decision.`
                : "Open detections, grouped by the host or person they belong to."
              : "Loading open detections."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={quietButton} onClick={() => void load()} disabled={loading} aria-label="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {top.length > 1 && !anyRunning && (
            <button
              type="button"
              className={primaryButton}
              disabled={starting.size > 0}
              onClick={() => void Promise.all(top.map((i) => start(i.subject.key, false)))}
            >
              Investigate top {top.length}
            </button>
          )}
        </div>
      </div>

      {track && track.decided > 0 && (
        <p className="mt-4 text-sm text-neutral-400">
          You agreed with the proposed verdict on <span className="text-neutral-100">{track.agreed} of {track.decided}</span> decisions.
          {track.missedThreats > 0 && (
            <span className="text-amber-300"> {plural(track.missedThreats, "real threat")} had been proposed as a false positive.</span>
          )}
        </p>
      )}

      <label className="mt-6 flex items-center gap-2.5 rounded-lg border border-neutral-800 bg-neutral-900/40 px-3 focus-within:border-neutral-600">
        <Search className="h-4 w-4 text-neutral-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by host, user or detection"
          aria-label="Filter the inbox"
          className="w-full bg-transparent py-2.5 text-[15px] text-neutral-100 outline-none! placeholder:text-neutral-500"
        />
      </label>

      {(error || data?.sourceError) && (
        <div role="alert" className="mt-4 rounded-lg border border-amber-800 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
          {error ?? `Open detections couldn't be loaded, so only saved investigations are shown. ${data?.sourceError}`}
        </div>
      )}

      {!data && loading && (
        <div className="mt-6 space-y-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[72px] animate-pulse rounded-xl bg-neutral-900/60" />
          ))}
        </div>
      )}

      {data && sections.length === 0 && !data.sourceError && (
        <div className="mt-16 text-center">
          <p className="text-lg text-neutral-200">{query ? "Nothing matches that filter." : "No open detections."}</p>
          {!query && <p className="mt-1 text-sm text-neutral-500">New ones from the last 14 days show up here.</p>}
        </div>
      )}

      {sections.map((s) => (
        <section key={s.id} className="mt-8" aria-labelledby={`inbox-${s.id}`}>
          <div className="mb-2 flex items-baseline gap-2.5">
            <h2 id={`inbox-${s.id}`} className="text-sm font-medium text-neutral-200">{s.title}</h2>
            <span className="text-sm text-neutral-500">{s.items.length}</span>
            {s.hint && <span className="hidden text-sm text-neutral-600 sm:inline">{s.hint}</span>}
          </div>
          <ul className="overflow-hidden rounded-xl border border-neutral-800 divide-y divide-neutral-800">
            {s.items.map((i) => (
              <Row key={i.subject.key} item={i} busy={starting.has(i.subject.key)} onStart={() => void start(i.subject.key, true)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ item, busy, onStart }: { item: InboxItem; busy: boolean; onStart: () => void }) {
  const { subject, investigation: inv, newSince } = item;
  const Icon = KIND_ICON[subject.kind];
  const names = [...new Set(subject.detections.map((d) => d.name))];
  const current = inv && (inv.status === "ready" || inv.status === "running");
  const line =
    inv?.status === "running"
      ? `${inv.phase}…`
      : inv?.status === "ready" && inv.headline
        ? inv.headline
        : `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;
  const count = subject.detections.length + subject.omitted;
  const body = (
    <>
      <span className={`h-10 w-1 shrink-0 rounded-full ${severityBar(subject.severity)}`} title={`${subject.severityName} severity`} />
      <Icon className="h-[18px] w-[18px] shrink-0 text-neutral-500" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="truncate text-[15px] font-medium text-neutral-50">{subject.title}</span>
          <span className="text-xs text-neutral-500">
            {subject.severityName} · {plural(count, "detection")}
            {subject.newestAt ? ` · ${ago(subject.newestAt)}` : ""}
          </span>
          {subject.contained && <span className="text-xs text-teal-300">Contained</span>}
          {newSince > 0 && <span className="text-xs text-amber-300">{newSince} new since last investigated</span>}
          {inv?.status === "failed" && <span className="text-xs text-amber-300">Last run didn&apos;t finish</span>}
        </span>
        <span className="mt-0.5 block truncate text-sm text-neutral-400">{line}</span>
      </span>
    </>
  );
  const rowClass = "flex min-w-0 flex-1 items-center gap-3.5 px-4 py-3.5 text-left";
  return (
    <li className="flex items-center transition-colors hover:bg-neutral-900/50">
      {inv ? (
        <Link href={`/investigations/${inv.id}`} className={rowClass}>
          {body}
        </Link>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
      <div className="flex shrink-0 items-center gap-2.5 pr-4">
        {isRunning(inv) && <Loader2 className="h-4 w-4 animate-spin text-neutral-400" aria-label="Investigating" />}
        {inv?.decision ? (
          <VerdictChip verdict={inv.decision} />
        ) : inv?.status === "ready" && inv.verdict ? (
          <VerdictChip verdict={inv.verdict} prefix={inv.verdict === "inconclusive" ? undefined : "Likely"} />
        ) : null}
        {!current || newSince > 0 ? (
          <button type="button" className={quietButton} disabled={busy} onClick={onStart} aria-label={`Investigate ${subject.title}`}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {inv ? "Investigate again" : "Investigate"}
          </button>
        ) : (
          <ChevronRight className="h-4 w-4 text-neutral-600" />
        )}
      </div>
    </li>
  );
}
