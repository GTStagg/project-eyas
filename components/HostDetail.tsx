"use client";

// One page for one host: what's wrong with it, what's been done about it, and
// what to do next. Everything loads from Falcon and Eyas's own records; Claude
// is only used when a button that says so is clicked.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ChartNoAxesColumn, ChevronRight, Loader2 } from "lucide-react";
import { hostContext } from "@/lib/ask";
import type { DetectionsResult, HostDetection, HostRecord, HostResult, VulnerabilitiesResult } from "@/lib/hosts/detail";
import type { InvestigationSummary } from "@/lib/investigations/types";
import AgentReport from "./AgentReport";
import { useAskAbout } from "./ChatDock";
import { IrChip, endpointIrEligibility } from "./irEligibility";
import { VerdictChip, ago, plural, postJson } from "./investigations/shared";
import { Look } from "./Look";
import { TimelinePanel } from "./investigations/Timeline";
import { useToast } from "./ToastProvider";
import { EmptyRow, NeedsAccess, Notice, Section, SeverityBadge, SkeletonRows, StatTile, primaryButton, quietButton, severityName } from "./ui";

type History = {
  ok: true;
  investigations: InvestigationSummary[];
  responses: Array<{ href: string; startedAt: number; outcome: string }>;
};

/** One part of the page. `host` stays null until it can be asked for. */
function usePart<T extends object>(part: string, host: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!host) return;
    setError(null);
    try {
      const r = await fetch(`/api/hosts/detail?part=${part}&host=${encodeURIComponent(host)}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
      if (!r.ok || !j || j.ok === false) throw new Error(j?.error ?? "This couldn't load.");
      setData(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [part, host]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, load };
}

const ISOLATION: Record<string, string> = {
  contained: "Isolated from the network",
  containment_pending: "Being isolated",
  lift_containment_pending: "Being released",
};

const OUTCOME: Record<string, string> = {
  errored: "Had errors",
  no_findings: "No action taken",
  released: "Released",
  held: "Held in quarantine",
  remediated: "Cleaned up",
  in_progress: "In progress",
};

export default function HostDetail({ id, irEnabled }: { id: string; irEnabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const [timeline, setTimeline] = useState(false);
  const found = usePart<Exclude<HostResult, { ok: false }>>("host", id);
  const host = found.data && "host" in found.data ? found.data.host : null;
  const aid = host?.aid ?? null;
  const detections = usePart<Exclude<DetectionsResult, { ok: false }>>("detections", aid);
  const vulnerabilities = usePart<Exclude<VulnerabilitiesResult, { ok: false }>>("vulnerabilities", aid);
  const history = usePart<History>("history", aid);

  const d = detections.data && "open" in detections.data ? detections.data : null;
  const v = vulnerabilities.data && "fixes" in vulnerabilities.data ? vulnerabilities.data : null;
  const past = history.data?.investigations ?? [];
  const running = past.find((i) => i.status === "running");
  const latest = past.find((i) => i.status === "ready");
  const toDecide = latest && !latest.decision ? latest : null;
  const groups = d ? groupDetections(d.open) : [];
  useAskAbout(host && hostContext({ hostname: host.hostname, aid: host.aid, detectionIds: d?.open.map((x) => x.id) }));

  if (!host) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Back />
        <h1 className="break-words text-3xl font-semibold tracking-tight text-white">{id}</h1>
        {found.error ? (
          <Failed error={found.error} retry={found.load} />
        ) : !found.data ? (
          <SkeletonRows rows={3} className="h-24" />
        ) : "scope_pending" in found.data ? (
          <NeedsAccess what="Hosts: read" />
        ) : "similar" in found.data && found.data.similar.length > 0 ? (
          <Section title="No host has exactly this name" hint="These come close. Pick the one you mean.">
            <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
              {found.data.similar.map((h) => (
                <li key={h.aid}>
                  <Link href={`/hosts/${h.aid}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-neutral-900/70">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-neutral-50">{h.hostname ?? h.aid}</span>
                      <span className="text-xs text-neutral-500">{[h.os ?? h.platform, h.lastUser, h.lastSeen && `seen ${ago(h.lastSeen)}`].filter(Boolean).join(" · ")}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-neutral-600" />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        ) : (
          <EmptyRow>
            No host with this name or id has a Falcon sensor here.{" "}
            <Link href="/hosts" className="text-neutral-200 underline underline-offset-4">Search all hosts</Link>
          </EmptyRow>
        )}
      </div>
    );
  }

  const others = found.data && "others" in found.data ? found.data.others : [];
  const name = host.hostname ?? host.aid;
  const isolation = ISOLATION[host.status ?? ""];
  const investigate = async () => {
    setStarting(true);
    try {
      const { id: run } = await postJson<{ id: string }>("/api/investigations", { subject_key: `host:${host.aid}` });
      router.push(`/investigations/${run}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), { kind: "error" });
      setStarting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Back />
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-3xl font-semibold tracking-tight text-white">{name}</h1>
            <p className="mt-1.5 text-[15px] text-neutral-400">
              {[host.os ?? host.platform, host.role, host.lastSeen && `seen ${ago(host.lastSeen)}`].filter(Boolean).join(" · ")}
              {isolation && <span className="text-teal-300"> · {isolation}</span>}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {running ? (
              <Link href={`/investigations/${running.id}`} className={primaryButton}>See the investigation</Link>
            ) : toDecide ? (
              <Link href={`/investigations/${toDecide.id}`} className={primaryButton}>Review and decide</Link>
            ) : (
              d &&
              d.openTotal > 0 && (
                <button type="button" className={primaryButton} disabled={starting} title="Read-only. Uses Claude credit." onClick={() => void investigate()}>
                  {starting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Investigate
                </button>
              )
            )}
            <IrChip
              size="md"
              label="Incident response"
              eligibility={endpointIrEligibility(
                { device_id: host.aid, hostname: host.hostname, platform_name: host.platform, rtr_state: host.rtrState, product_type_desc: host.role },
                irEnabled,
              )}
            />
          </div>
        </div>
        {others.length > 0 && (
          <p className="mt-3 text-sm text-amber-300">
            {plural(others.length, "older record")} {others.length === 1 ? "has" : "have"} this name:{" "}
            {others.slice(0, 5).map((o, i) => (
              <span key={o.aid}>
                {i > 0 && ", "}
                <Link href={`/hosts/${o.aid}`} className="underline underline-offset-4">
                  {o.lastSeen ? `seen ${ago(o.lastSeen)}` : o.aid.slice(0, 8)}
                </Link>
              </span>
            ))}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Open detections" value={d ? d.openTotal.toLocaleString() : "–"} sub={
            [
              // Today and Detections count the last 14 days, so say when this differs.
              d?.recentTotal != null && d.recentTotal !== d.openTotal && `${d.recentTotal.toLocaleString()} from the last 14 days`,
              d?.closedTotal && `${d.closedTotal.toLocaleString()} closed in 30 days`,
            ]
              .filter(Boolean)
              .join(", ") || undefined
          } tone={d?.open.some((x) => x.severity >= 60) ? "bad" : undefined} />
        <StatTile label="Being exploited" value={count(v?.exploited)} sub="vulnerabilities used in attacks" tone={v?.exploited ? "bad" : undefined} />
        <StatTile label="Critical and high" value={count(v?.serious)} sub={v?.open != null ? `of ${v.open.toLocaleString()} open` : undefined} />
        <StatTile label="Network" value={isolation ? (host.status === "contained" ? "Isolated" : isolation) : "Connected"} tone={isolation ? "good" : undefined} />
      </div>

      <Section
        title="Open detections"
        count={d?.openTotal}
        right={
          d && d.open.length > 1 && !running && !toDecide ? (
            <button type="button" className={quietButton} onClick={() => setTimeline(true)}>
              <ChartNoAxesColumn className="h-4 w-4" /> Decide by time or kind
            </button>
          ) : undefined
        }
      >
        <Part part={detections} access="Alerts: read">
          {d &&
            (d.open.length === 0 ? (
              <EmptyRow>Nothing is open on this host.</EmptyRow>
            ) : (
              <Rows items={groups} first={6} note={d.openTotal > d.open.length ? `From the newest ${d.open.length} of ${d.openTotal.toLocaleString()}.` : undefined}>
                {(x) => (
                  <li key={x.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge name={severityName(x.severity)} />
                      <span className="text-[15px] font-medium text-neutral-50">{x.name}</span>
                      {x.count > 1 && <span className="text-sm text-neutral-500">×{x.count}</span>}
                      {x.status === "in_progress" && <span className="text-xs text-neutral-400">In progress</span>}
                    </div>
                    {x.meaning && <p className="mt-1 text-sm text-neutral-400">{x.meaning}</p>}
                    <p className="mt-1 text-[13px] text-neutral-500">
                      {[x.technique, ago(x.createdAt)].filter(Boolean).join(" · ")}
                      {x.user && <> · <Look kind="account" value={x.user} /></>}
                      {x.sha256 && <> · <Look kind="file" value={x.sha256} label={x.filename ?? x.sha256.slice(0, 12)} /></>}
                    </p>
                    {x.cmdline && <p className="mt-1 truncate font-mono text-xs text-neutral-400" title={x.cmdline}>{x.cmdline}</p>}
                  </li>
                )}
              </Rows>
            ))}
        </Part>
      </Section>

      <Section title="What to patch first" hint="Updates that close the most vulnerabilities used in attacks come first.">
        <Part part={vulnerabilities} access="Vulnerabilities: read">
          {v &&
            (v.fixes.length === 0 ? (
              <EmptyRow>{v.open ? "Nothing critical, high or used in attacks." : "No open vulnerabilities."}</EmptyRow>
            ) : (
              <Rows items={v.fixes} first={6} note={v.partial ? `Counted from ${v.checked.toLocaleString()} of this host's most serious vulnerabilities. There are more, so each update closes at least this many.` : undefined}>
                {(x) => (
                  <li key={`${x.fixable}:${x.title}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                    {x.worst && <SeverityBadge name={x.worst.charAt(0) + x.worst.slice(1).toLowerCase()} />}
                    <span className="min-w-0 truncate text-[15px] font-medium text-neutral-50">{x.title}</span>
                    {!x.fixable && <span className="text-xs text-neutral-400">No fix. Consider removing it.</span>}
                    <span className="basis-full text-[13px] text-neutral-500">
                      {x.count === 1 ? "1 vulnerability" : `${x.count.toLocaleString()} vulnerabilities`}
                      {x.exploited > 0 && <span className="text-red-300">, {x.exploited.toLocaleString()} used in attacks</span>}
                    </span>
                  </li>
                )}
              </Rows>
            ))}
        </Part>
      </Section>

      <Section title="What's been done here">
        <Part part={history}>
          {history.data &&
            (history.data.investigations.length + history.data.responses.length === 0 ? (
              <EmptyRow>Nobody has investigated or responded to this host from Eyas.</EmptyRow>
            ) : (
              <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
                {history.data.investigations.map((i) => (
                  <Done key={i.id} href={`/investigations/${i.id}`} title={i.headline ?? (i.manual ? "Decided from Today" : i.status === "running" ? "Investigation running" : "Investigation")} at={i.createdAt}>
                    {i.decision ? <VerdictChip verdict={i.decision} /> : i.status === "ready" ? <span className="text-xs text-amber-300">Needs your decision</span> : null}
                  </Done>
                ))}
                {history.data.responses.map((r) => (
                  <Done key={r.href} href={r.href} title="Incident response" at={r.startedAt}>
                    <span className="text-xs text-neutral-400">{OUTCOME[r.outcome] ?? r.outcome}</span>
                  </Done>
                ))}
              </ul>
            ))}
        </Part>
      </Section>

      {host.hostname && (
        <AgentReport
          title="Host report"
          description="Claude reads this host's detections, vulnerabilities and live state, and writes up the risk and what to do."
          endpoint="/api/investigate"
          body={{ hostname: host.hostname }}
          webhookTitle={`Falcon investigation · ${host.hostname}`}
          webhookSource="investigate"
        />
      )}

      <Facts host={host} />

      <TimelinePanel
        host={timeline ? { aid: host.aid, name } : null}
        onClose={() => setTimeline(false)}
        onDone={() => {
          void detections.load();
          void history.load();
        }}
      />
    </div>
  );
}

/** The same detection firing again is one row. Keeps the order it came in. */
function groupDetections(list: HostDetection[]): Array<HostDetection & { count: number }> {
  const out = new Map<string, HostDetection & { count: number }>();
  for (const x of list) {
    const key = `${x.name}|${x.technique}|${x.severity}|${x.status}`;
    const g = out.get(key);
    if (g) g.count += 1;
    else out.set(key, { ...x, count: 1 });
  }
  return [...out.values()];
}

const count = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString());

function Back() {
  return (
    <Link href="/hosts" className="inline-flex items-center gap-1.5 text-sm text-neutral-500 transition-colors hover:text-neutral-200">
      <ArrowLeft className="h-4 w-4" /> Hosts
    </Link>
  );
}

function Failed({ error, retry }: { error: string; retry: () => Promise<void> }) {
  return (
    <Notice>
      {error}{" "}
      <button type="button" onClick={() => void retry()} className="font-medium underline underline-offset-4">Try again</button>
    </Notice>
  );
}

function Part({ part, access, children }: { part: { data: object | null; error: string | null; load: () => Promise<void> }; access?: string; children: ReactNode }) {
  if (part.error) return <Failed error={part.error} retry={part.load} />;
  if (!part.data) return <SkeletonRows rows={2} />;
  if ("scope_pending" in part.data) {
    return <Notice>Eyas needs the {access} permission to show this. Add it to your Falcon API client and refresh.</Notice>;
  }
  return children;
}

function Rows<T>({ items, first, note, children }: { items: T[]; first: number; note?: string; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">{(all ? items : items.slice(0, first)).map(children)}</ul>
      {items.length > first && !all && (
        <button type="button" onClick={() => setAll(true)} className={`${quietButton} mt-2.5 w-full`}>Show {items.length - first} more</button>
      )}
      {note && <p className="mt-2.5 text-[13px] text-neutral-500">{note}</p>}
    </>
  );
}

function Done({ href, title, at, children }: { href: string; title: string; at: number; children: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-neutral-900/70">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-neutral-100">{title}</span>
          <span className="text-xs text-neutral-500">{ago(at)}</span>
        </span>
        {children}
        <ChevronRight className="h-4 w-4 shrink-0 text-neutral-600" />
      </Link>
    </li>
  );
}

function Facts({ host }: { host: HostRecord }) {
  const rows: Array<[string, string | undefined]> = [
    ["Last signed in", host.lastUser],
    ["Local address", host.localIp],
    ["Public address", host.externalIp],
    ["Domain", host.domain],
    ["Sensor version", host.agentVersion],
    ["Reduced functionality", host.reducedFunctionality === "yes" ? "Yes, the sensor isn't fully protecting this host" : undefined],
    ["First seen", host.firstSeen && new Date(host.firstSeen).toLocaleDateString()],
    ["Sensor id", host.aid],
  ];
  return (
    <Section title="About this host">
      <dl className="grid gap-x-8 gap-y-3 rounded-xl border border-neutral-800 px-4 py-4 text-sm sm:grid-cols-2">
        {rows.filter(([, value]) => value).map(([term, value]) => (
          <div key={term} className="min-w-0">
            <dt className="text-[13px] text-neutral-500">{term}</dt>
            <dd className="break-words text-neutral-200">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
