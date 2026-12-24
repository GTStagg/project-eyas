"use client";

// Spread map: the hosts and accounts one file, account or command was detected
// on, in the order Falcon first detected it. It shows order, never cause.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import type { SpreadResult } from "@/lib/hosts/spread";
import { SPREAD_DAYS, SPREAD_HOSTS, spreadQuery, took, type Spread, type SpreadHost } from "@/lib/spread";
import SnackPanel from "./SnackPanel";
import { Look } from "./Look";
import { buildPrimerHref } from "./primerHandoff";
import { useSpread, type SpreadTarget } from "./spreadContext";
import { plural } from "./investigations/shared";
import { EmptyRow, NeedsAccess, Notice, SkeletonRows, StatTile, quietButton } from "./ui";

const KIND = { file: "File", account: "Account", command: "Command" };
const when = (t: number) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const nameOf = (h: SpreadHost) => h.hostname ?? "Unnamed host";

export default function SpreadPanel() {
  const { target, open, close } = useSpread();
  return (
    <SnackPanel open={open} onClose={close} level={1} width="xl" title="How far it spread" subtitle={target ? `${KIND[target.anchor.kind]} · ${target.label}` : ""}>
      {target && <Body key={spreadQuery(target.anchor)} target={target} />}
    </SnackPanel>
  );
}

function Body({ target }: { target: SpreadTarget }) {
  const [data, setData] = useState<SpreadResult | null>(null);
  const [again, setAgain] = useState(0);
  const url = `/api/spread?${spreadQuery(target.anchor)}`;
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    fetch(url, { cache: "no-store", signal: c.signal })
      .then(async (r) => setData((await r.json()) as SpreadResult))
      .catch((e: unknown) => c.signal.aborted || setData({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return () => c.abort();
  }, [url, again]);

  if (!data) {
    return (
      <div role="status">
        <span className="sr-only">Looking in Falcon…</span>
        <SkeletonRows rows={5} className="h-16" />
      </div>
    );
  }
  if (!data.ok) {
    return (
      <Notice tone="error">
        {data.error}{" "}
        <button type="button" onClick={() => setAgain((n) => n + 1)} className="font-medium underline underline-offset-4">Try again</button>
      </Notice>
    );
  }
  if ("scope_pending" in data) return <NeedsAccess what="Alerts: read" />;
  if (data.spread.hosts.length === 0) return <EmptyRow>Falcon has no endpoint detections for it in the last {SPREAD_DAYS} days.</EmptyRow>;
  return <Map spread={data.spread} target={target} />;
}

function Map({ spread, target }: { spread: Spread; target: SpreadTarget }) {
  const { hosts, accounts } = spread;
  const [picked, setPicked] = useState<string | null>(null);
  const from = hosts[0].first;
  const to = useMemo(() => Math.max(...hosts.map((h) => h.last)), [hosts]);
  const account = accounts.find((a) => a.name === picked);
  const known = hosts.filter((h) => h.isolated !== null);
  const loose = known.filter((h) => !h.isolated).length;
  const shared = accounts.some((a) => a.aids.length > 1);
  const some = spread.leftOut > 0;

  return (
    <div className="space-y-6 text-sm">
      <p className="text-[15px] leading-relaxed text-neutral-200">
        First detected on <Look kind="host" value={hosts[0].aid} label={nameOf(hosts[0])} className="font-medium text-neutral-50" />, {when(from)}
        {hosts.length > 1 ? `, then on ${plural(hosts.length - 1, "more host")} within ${took(hosts[hosts.length - 1].first - from)}.` : ". Falcon hasn't detected it anywhere else."}
        {spread.builtIn && <span className="text-neutral-400"> {spread.file} comes with Windows, so being on several hosts doesn&apos;t mean they&apos;re linked.</span>}
      </p>

      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Hosts" value={`${hosts.length}${some ? "+" : ""}`} sub={known.length === 0 ? undefined : loose === 0 ? "all isolated" : loose === hosts.length ? "none isolated" : `${loose} not isolated`} />
        <StatTile label="Accounts" value={`${accounts.length}${some || spread.moreAccounts ? "+" : ""}`} />
        <StatTile label="Detections" value={spread.detections.toLocaleString()} sub={`on hosts, in ${SPREAD_DAYS} days`} />
      </div>

      {accounts.length > (target.anchor.kind === "account" ? 1 : 0) && (
        <section>
          <h3 className="mb-2 text-[13px] text-neutral-500">Accounts, by first detection{hosts.length > 1 ? ". Pick one to see its hosts." : ""}</h3>
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) =>
              hosts.length > 1 ? (
                <button
                  key={a.name}
                  type="button"
                  aria-pressed={a.name === picked}
                  onClick={() => setPicked(a.name === picked ? null : a.name)}
                  className={`max-w-full rounded-lg border px-2.5 py-1.5 text-left text-[13px] transition-colors [overflow-wrap:anywhere] ${a.name === picked ? "border-sky-500 bg-sky-500/10 text-neutral-50" : "border-neutral-800 text-neutral-200 hover:border-neutral-600"}`}
                >
                  {a.name} <span className="text-neutral-500">{plural(a.aids.length, "host")}</span>
                </button>
              ) : (
                <Look key={a.name} kind="account" value={a.name} />
              ),
            )}
          </div>
          {shared && <p className="mt-2 text-xs text-neutral-500">Matched by name only. A local account with the same name on two hosts is two accounts.</p>}
        </section>
      )}

      <section>
        <h3 className="mb-2 text-[13px] text-neutral-500">Hosts, by first detection</h3>
        <ol className="divide-y divide-neutral-800/70 rounded-xl border border-neutral-800">
          {hosts.map((h, i) => (
            <Row key={h.aid} host={h} n={i + 1} from={from} to={to} dim={account !== undefined && !account.aids.includes(h.aid)} />
          ))}
        </ol>
        {to > from && (
          <div aria-hidden="true" className="mt-1.5 hidden justify-between pl-[calc(50%+0.5rem)] pr-4 text-[11px] text-neutral-500 sm:flex">
            <span>{when(from)}</span>
            <span>{when(to)}</span>
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-neutral-500">
          This is the order Falcon first detected it in, over the last {SPREAD_DAYS} days. It doesn&apos;t show how it got from one host to the next.
          {some && ` Only the ${SPREAD_HOSTS} hosts with the most detections are here; ${spread.leftOut.toLocaleString()} ${spread.leftOut === 1 ? "detection" : "detections"} on others ${spread.leftOut === 1 ? "is" : "are"} left out, so an earlier host may be missing.`}
        </p>
      </section>

      {target.primer && (
        <Link href={buildPrimerHref(target.primer)} className={quietButton}>
          <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} /> Have Claude reconstruct it
        </Link>
      )}
    </div>
  );
}

function Row({ host: h, n, from, to, dim }: { host: SpreadHost; n: number; from: number; to: number; dim: boolean }) {
  const span = Math.max(1, to - from);
  const left = ((h.first - from) / span) * 100;
  const width = ((h.last - h.first) / span) * 100;
  const who = h.accounts;
  return (
    <li className={`grid gap-x-4 gap-y-2.5 px-4 py-3 transition-opacity sm:grid-cols-2 sm:items-center ${dim ? "opacity-35" : ""}`}>
      <div className="flex min-w-0 gap-3">
        <span aria-hidden="true" className="w-5 shrink-0 text-right tabular-nums text-neutral-500">{n}</span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Look kind="host" value={h.aid} label={nameOf(h)} className="font-medium text-neutral-50" />
            {h.isolated && <span className="text-xs text-teal-300">Isolated</span>}
          </div>
          <p className="mt-0.5 text-[13px] text-neutral-400">
            {n === 1 ? when(h.first) : <>{when(h.first)}, {took(h.first - from)} after the first</>} · {h.count.toLocaleString()} {h.count === 1 ? "detection" : "detections"}
          </p>
          {(who.length > 0 || h.own) && (
            <p className="mt-0.5 text-[13px] text-neutral-500">
              {who.slice(0, 3).map((u, i) => (
                <span key={u}>
                  {i > 0 && ", "}
                  <Look kind="account" value={u} className="text-neutral-300" />
                </span>
              ))}
              {who.length > 3 && ` and ${who.length - 3} more`}
              {h.own && (who.length > 0 ? ", and the computer itself" : "Ran as the computer itself")}
            </p>
          )}
          {h.lateral && <p className="mt-0.5 text-[13px] text-amber-300">Falcon detected lateral movement here</p>}
        </div>
      </div>
      {to > from && (
        <div aria-hidden="true" className="ml-8 h-3 sm:ml-0">
          <div className="relative h-full border-b border-neutral-800">
            <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-sky-500/50" style={{ left: `${left}%`, width: `${width}%` }} />
            <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500 ring-2 ring-neutral-950" style={{ left: `${left}%` }} />
          </div>
        </div>
      )}
    </li>
  );
}
