"use client";

// Every decision made here: what the AI proposed, what the person chose and
// what Falcon said afterwards. Read from Eyas's own records.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import { ANSWER_LABEL, SOURCE_LABEL, STATUS_LABEL, VERDICT_WORD, toCsv, type Change, type Decision, type Result } from "@/lib/decisions/log";
import HostLink from "./HostLink";
import PageHero from "./PageHero";
import { useKept } from "./kept";
import { VerdictChip, plural } from "./investigations/shared";
import { EmptyRow, Notice, SkeletonRows, StatTile, quietButton, textField } from "./ui";

const PERIODS = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 0, label: "All" },
] as const;

type Show = "all" | "changed" | "problem" | "refused" | "open";
const SHOW: Array<{ id: Show; label: string; keep: (d: Decision) => boolean }> = [
  { id: "all", label: "Everything", keep: () => true },
  { id: "changed", label: "Changed something", keep: (d) => d.result === "confirmed" || d.result === "accepted" },
  { id: "problem", label: "Needs a look", keep: (d) => d.result === "problem" },
  { id: "refused", label: "Refused or not answered", keep: (d) => d.answer === "refused" || d.answer === "unanswered" },
  { id: "open", label: "Not decided yet", keep: (d) => d.answer === "open" },
];

const text = (d: Decision) =>
  [d.title, d.host?.hostname, d.host?.aid, d.note, d.proposal?.headline, SOURCE_LABEL[d.source], ...d.changes.flatMap((c) => [c.title, c.target, c.detail, ...(c.facts ?? []).map((f) => f.value)])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

function dayOf(at: number): string {
  const day = new Date(at).setHours(0, 0, 0, 0);
  const gap = Math.round((new Date().setHours(0, 0, 0, 0) - day) / 86_400_000);
  if (gap === 0) return "Today";
  if (gap === 1) return "Yesterday";
  return new Date(at).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", ...(gap > 300 ? { year: "numeric" } : {}) });
}

const pill = (on: boolean) =>
  `rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${on ? "bg-neutral-800 text-neutral-50" : "text-neutral-400 hover:text-neutral-100"}`;

export default function DecisionLog() {
  const [days, setDays] = useKept<number>("decisions-days", () => 30);
  const [show, setShow] = useKept<Show>("decisions-show", () => "all");
  const [find, setFind] = useKept<string>("decisions-find", () => "");
  const [data, setData] = useState<{ days: number; decisions: Decision[]; more: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const r = await fetch(`/api/decisions?days=${days}`, { cache: "no-store", signal });
      const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; decisions: Decision[]; more: boolean } | null;
      if (!r.ok || !j?.ok) throw new Error(j?.error ?? "The log couldn't load.");
      setData({ days, decisions: j.decisions, more: j.more });
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : String(e));
    }
  }, [days]);
  useEffect(() => {
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, [load]);

  const all = useMemo(() => (data?.days === days ? data.decisions : null), [data, days]);
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const keep = SHOW.find((s) => s.id === show)!.keep;
    return (all ?? []).filter((d) => keep(d) && (words.length === 0 || words.every((w) => text(d).includes(w))));
  }, [all, find, show]);

  const made = (all ?? []).filter((d) => d.answer !== "open");
  const compared = made.filter((d) => d.agreed !== null);
  const count = (r: Result) => made.filter((d) => d.result === r).length;

  function save() {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `eyas-decisions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let day = "";
  return (
    <>
      <PageHero
        eyebrow="Decision log"
        title="What the AI proposed, what you decided, and what Falcon confirmed."
        right={
          <button type="button" className={quietButton} onClick={save} disabled={shown.length === 0}>
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Export {shown.length > 0 ? plural(shown.length, "decision") : "to a spreadsheet"}
          </button>
        }
      />

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-4">Try again</button>
        </Notice>
      )}

      {all && made.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Decisions" value={made.length.toLocaleString()} sub={days ? `in the last ${days} days` : "since the first one"} />
          <StatTile
            label="Same verdict as the AI"
            value={compared.length ? `${compared.filter((d) => d.agreed).length} of ${compared.length}` : "—"}
            sub={compared.length ? "where it proposed one" : "no proposals decided"}
          />
          <StatTile label="Confirmed by Falcon" value={count("confirmed").toLocaleString()} sub={count("accepted") ? `${count("accepted").toLocaleString()} more accepted, not re-read` : "read back after the change"} />
          <StatTile label="Needs a look" value={count("problem").toLocaleString()} tone={count("problem") ? "warn" : undefined} sub="failed, partly done or unclear" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder="Find a host, a note or a change"
          aria-label="Find in the log"
          className={`${textField} min-w-0 flex-1 basis-60 !py-2 !text-sm`}
        />
        <select
          value={show}
          onChange={(e) => setShow(e.target.value as Show)}
          aria-label="Which decisions to show"
          className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-200"
        >
          {SHOW.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <div role="group" aria-label="Period" className="inline-flex rounded-lg border border-neutral-800 p-0.5">
          {PERIODS.map((p) => (
            <button key={p.days} type="button" aria-pressed={p.days === days} onClick={() => setDays(p.days)} className={pill(p.days === days)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {!all ? (
        !error && <SkeletonRows rows={6} />
      ) : shown.length === 0 ? (
        <EmptyRow>
          {all.length > 0 ? (
            "Nothing here matches. Try another filter or a longer period."
          ) : (
            <>
              No decisions {days ? "in this period" : "yet"}. Verdicts from{" "}
              <Link href="/inbox" className="text-neutral-200 underline underline-offset-4">Today</Link> and approvals in a conversation show up here.
            </>
          )}
        </EmptyRow>
      ) : (
        <div className="overflow-hidden rounded-xl border border-neutral-800">
          <div aria-hidden className="hidden grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_1.25rem] gap-4 border-b border-neutral-800 bg-neutral-900/40 px-4 py-2 text-xs font-medium text-neutral-500 lg:grid">
            <span>Time</span>
            <span>What</span>
            <span>The AI proposed</span>
            <span>You decided</span>
            <span>What happened</span>
          </div>
          {shown.map((d) => {
            const label = dayOf(d.at);
            const first = label !== day;
            day = label;
            return (
              <div key={d.id}>
                {first && <h2 className="border-b border-neutral-800 bg-neutral-950 px-4 pb-1.5 pt-3 text-[13px] font-medium text-neutral-400">{label}</h2>}
                <Row d={d} />
              </div>
            );
          })}
        </div>
      )}

      {data?.more && <Notice>Only the newest {data.decisions.length.toLocaleString()} are listed. Pick a shorter period to see and export all of it.</Notice>}

      <p className="max-w-3xl text-[13px] leading-relaxed text-neutral-500">
        Covers verdicts, plans you approved, and requests answered in a conversation or an incident response. Conversations are included from this version on.
        Changes you make with other buttons, such as releasing a quarantined file, aren&apos;t listed. Eyas has one shared sign-in, so it can&apos;t say which person decided.
      </p>
    </>
  );
}

const Cell = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex min-w-0 gap-3 lg:block">
    <span className="w-24 shrink-0 text-xs leading-6 text-neutral-500 lg:hidden">{label}</span>
    <div className="min-w-0 text-sm text-neutral-300">{children}</div>
  </div>
);

const DOT: Record<Result, string> = {
  confirmed: "bg-emerald-500",
  accepted: "bg-sky-500",
  problem: "bg-amber-500",
  none: "bg-neutral-600",
};

function outcomeText(d: Decision): string {
  if (d.answer === "open") return "Waiting for you";
  if (d.answer === "verdict") return "Kept in Eyas, nothing changed in Falcon";
  if (d.answer !== "approved") return "Nothing was run";
  const running = d.changes.find((c) => c.status === "running");
  if (running) return STATUS_LABEL.running;
  const ran = d.changes.filter((c) => c.status !== "left_out");
  const worst = ran.find((c) => ["failed", "unknown", "partial"].includes(c.status)) ?? ran.find((c) => c.status !== "confirmed" && c.status !== "already_done") ?? ran[0];
  if (!worst) return "Nothing was run";
  return ran.length > 1 && ran.every((c) => c.status === worst.status) ? `${STATUS_LABEL[worst.status]}, all ${ran.length}` : STATUS_LABEL[worst.status];
}

function Row({ d }: { d: Decision }) {
  const [open, setOpen] = useState(false);
  const more = d.changes.length > 0 || d.note || d.proposal?.headline || d.proposal?.loweredFrom;
  return (
    <div className="border-b border-neutral-800 last:border-b-0">
      <div className="grid gap-x-4 gap-y-1.5 px-4 py-3 lg:grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_1.25rem] lg:items-start">
        <time dateTime={new Date(d.at).toISOString()} title={new Date(d.at).toLocaleString()} className="text-[13px] leading-6 tabular-nums text-neutral-500">
          {new Date(d.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
        </time>
        <div className="min-w-0">
          <div className="break-words text-[15px] font-medium leading-6 text-neutral-50">
            {d.host && d.title.startsWith(d.host.hostname ?? "\0") ? (
              <>
                <HostLink host={d.host.hostname} aid={d.host.aid} />
                {d.title.slice(d.host.hostname!.length)}
              </>
            ) : (
              d.title
            )}
          </div>
          <div className="truncate text-xs text-neutral-500">
            {SOURCE_LABEL[d.source]}
            {d.host && !d.title.startsWith(d.host.hostname ?? "\0") && (
              <> · <HostLink host={d.host.hostname ?? "one host"} aid={d.host.aid} /></>
            )}
          </div>
        </div>
        <Cell label="AI proposed">
          {!d.proposal ? (
            <span className="text-neutral-500">Nothing, you decided directly</span>
          ) : d.proposal.verdict ? (
            <VerdictChip verdict={d.proposal.verdict} />
          ) : (
            "This change"
          )}
        </Cell>
        <Cell label="You decided">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {d.verdict && d.answer !== "open" ? <VerdictChip verdict={d.verdict} /> : <span className={d.answer === "open" ? "text-neutral-500" : ""}>{ANSWER_LABEL[d.answer]}</span>}
            {d.verdict && d.answer !== "approved" && d.answer !== "verdict" && <span className="text-neutral-400">{ANSWER_LABEL[d.answer]}</span>}
            {d.agreed === false && <span className="text-xs text-neutral-400">Different from the AI</span>}
          </span>
        </Cell>
        <Cell label="Result">
          <span className="flex items-start gap-2">
            <span aria-hidden className={`mt-2 h-2 w-2 shrink-0 rounded-full ${DOT[d.result]}`} />
            <span className={`leading-6 ${d.result === "problem" ? "text-amber-200" : ""}`}>{outcomeText(d)}</span>
          </span>
        </Cell>
        {more ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Details of ${d.title}`}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 justify-self-start rounded text-[13px] text-neutral-400 hover:text-neutral-100 lg:mt-1"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
            <span className="lg:hidden">{open ? "Hide details" : "Details"}</span>
          </button>
        ) : (
          <span />
        )}
      </div>
      {open && (
        <div className="space-y-3 px-4 pb-4 text-sm lg:pl-[6.5rem]">
          {d.proposal?.headline && <p className="max-w-3xl text-neutral-300">{d.proposal.headline}</p>}
          {d.proposal?.loweredFrom && (
            <p className="max-w-3xl text-neutral-400">
              The AI said {VERDICT_WORD[d.proposal.loweredFrom].toLowerCase()}. Eyas lowered it. {d.proposal.loweredWhy}
            </p>
          )}
          {d.note && (
            <p className="max-w-3xl text-neutral-300">
              <span className="text-neutral-500">Your note: </span>
              {d.note}
            </p>
          )}
          {d.changes.length > 0 && (
            <ul className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
              {d.changes.map((c, i) => (
                <ChangeRow key={i} c={c} />
              ))}
            </ul>
          )}
          {d.href && (
            <Link href={d.href} className="inline-block text-neutral-200 underline underline-offset-4">
              {d.source === "response" ? "Open the response record" : "Open the investigation"}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function ChangeRow({ c }: { c: Change }) {
  const problem = ["failed", "unknown", "partial", "not_run"].includes(c.status);
  return (
    <li className="px-3.5 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="font-medium text-neutral-100">{c.title}</span>
        <span className={`inline-flex items-center gap-1.5 text-[13px] ${problem ? "text-amber-200" : "text-neutral-300"}`}>
          {c.status === "running" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {STATUS_LABEL[c.status]}
        </span>
      </div>
      {c.target && <div className="break-words text-[13px] text-neutral-400">{c.target}</div>}
      {c.facts && c.facts.length > 0 && (
        <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
          {c.facts.map((f) => (
            <div key={f.label} className="flex min-w-0 gap-1.5">
              <dt className="shrink-0 text-neutral-500">{f.label}</dt>
              <dd className="min-w-0 break-all text-neutral-300">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {c.detail && <div className="mt-1 break-words text-[13px] text-neutral-400">{c.detail}</div>}
    </li>
  );
}
