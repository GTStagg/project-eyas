"use client";

// Quick look: click a file, account or host anywhere to see where else it
// shows up, without leaving the page. Reads Falcon only, no agent.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Copy, Waypoints } from "lucide-react";
import { hostHref, parseHostRef } from "@/lib/hosts/host-ref";
import type { DetectionsResult, HostResult } from "@/lib/hosts/detail";
import type { LookResult } from "@/lib/hosts/look";
import { parseLook, type LookHost, type LookKind } from "@/lib/look";
import SnackPanel from "./SnackPanel";
import { useSpread } from "./spreadContext";
import { useToast } from "./ToastProvider";
import { ago, plural, severityBar } from "./investigations/shared";
import { NeedsAccess, SkeletonRows, StatTile, quietButton, smallButton } from "./ui";

type Target = { kind: LookKind; value: string; label?: string };
const Ctx = createContext<((t: Target) => void) | null>(null);

const KIND: Record<LookKind, string> = { file: "File", account: "Account", host: "Host" };

export default function LookProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  const show = useCallback((t: Target) => {
    setTarget(t);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <SnackPanel
        open={open}
        onClose={close}
        level={2}
        title={target ? (target.label ?? target.value) : ""}
        subtitle={target ? (target.label && target.kind === "file" ? `${KIND.file} · ${target.value.slice(0, 16)}…` : KIND[target.kind]) : ""}
      >
        {target && <Body key={`${target.kind}:${target.value}`} target={target} show={show} close={close} />}
      </SnackPanel>
    </Ctx.Provider>
  );
}

const canLook = (kind: LookKind, value: string) => (kind === "host" ? parseHostRef(value) !== null : parseLook(kind, value) !== null);

/** The value itself, as a button. Plain text when it can't be looked up. */
export function Look({ kind, value, label, children, className = "" }: { kind: LookKind; value?: string | null; label?: string; children?: ReactNode; className?: string }) {
  const show = useContext(Ctx);
  const text = children ?? label ?? value;
  if (!value || !show || !canLook(kind, value)) return <span className={className}>{text}</span>;
  return (
    <button
      type="button"
      title="Quick look: where else this shows up"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        show({ kind, value, label });
      }}
      className={`cursor-pointer text-left [overflow-wrap:anywhere] underline decoration-neutral-600 decoration-dotted underline-offset-4 hover:decoration-neutral-200 ${className}`}
    >
      {text}
    </button>
  );
}

function useGet<T>(url: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    setState({ data: null, error: null });
    fetch(url, { cache: "no-store", signal: abort.signal })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
        if (!r.ok || j.ok === false) throw new Error(j.error ?? "Falcon didn't answer.");
        setState({ data: j, error: null });
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) setState({ data: null, error: e instanceof Error ? e.message : String(e) });
      });
    return () => abort.abort();
  }, [url, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

function Body({ target, show, close }: { target: Target; show: (t: Target) => void; close: () => void }) {
  return target.kind === "host" ? <HostLook id={target.value} /> : <Elsewhere kind={target.kind} value={target.value} label={target.label} show={show} close={close} />;
}

function Waiting({ error, retry }: { error: string | null; retry: () => void }) {
  if (!error) {
    return (
      <div role="status">
        <span className="sr-only">Looking in Falcon…</span>
        <SkeletonRows rows={3} className="h-20" />
      </div>
    );
  }
  return (
    <div role="alert">
      <p className="text-sm text-amber-300">{error}</p>
      <button type="button" className={`${quietButton} mt-3`} onClick={retry}>Try again</button>
    </div>
  );
}

function Elsewhere({ kind, value, label, show, close }: { kind: "file" | "account"; value: string; label?: string; show: (t: Target) => void; close: () => void }) {
  const spread = useSpread();
  const { data, error, retry } = useGet<Extract<LookResult, { ok: true }>>(`/api/look?${new URLSearchParams({ kind, value })}`);
  if (!data) return <Waiting error={error} retry={retry} />;
  const { activity: a, seen, seenMore } = data;
  const some = a && a.total !== null && a.total > a.read;
  const count = a ? (a.total ?? a.read) : 0;
  const least = (n: number, more: boolean) => `${more ? "At least " : ""}${n.toLocaleString()}`;
  const decided = a && [a.truePositive && `${a.truePositive.toLocaleString()} true positive`, a.falsePositive && `${a.falsePositive.toLocaleString()} false positive`].filter(Boolean).join(", ");
  return (
    <div className="space-y-6 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <StatTile label="Detections" value={a ? count.toLocaleString() : "–"} sub={a && count > 0 ? `${a.open.toLocaleString()} open${some ? ` in the newest ${a.read}` : ""}` : undefined} />
        <StatTile
          label={kind === "file" ? "Hosts that ran it" : "Hosts it last signed in to"}
          value={seen ? least(seen.length, seenMore) : "–"}
          sub={seen ? (kind === "file" ? "that Falcon still has a record of" : "in 30 days, where nobody signed in since") : "Falcon couldn't say"}
        />
      </div>
      {!a && <NeedsAccess what="Alerts: read" />}
      {decided && (
        <p className="text-neutral-300">
          Already decided: {decided}{some ? `, in the newest ${a!.read}` : ""}.
        </p>
      )}
      {a && a.hosts.length > 0 && <Hosts title={`Where it set off detections${some ? `, from the newest ${a.read}` : ""}`} hosts={a.hosts} counted />}
      {a && a.hosts.length > 1 && (
        <button
          type="button"
          className={quietButton}
          onClick={() => {
            const v = parseLook(kind, value);
            if (!v) return;
            close();
            spread.show({ anchor: { kind, values: [v] }, label: label ?? v });
          }}
        >
          <Waypoints className="h-3.5 w-3.5" /> See how far it spread
        </button>
      )}
      {seen && seen.length > 0 && <Hosts title={kind === "file" ? "Where it ran" : "Where it last signed in"} hosts={seen} />}
      {a && a.kinds.length > 0 && (
        <Part title="What it set off">
          <Kinds kinds={a.kinds} />
        </Part>
      )}
      {a && a.others.length > 0 && (
        <Part title={kind === "file" ? "Accounts that ran it" : "Files involved"}>
          <p className="break-words text-neutral-200">
            {a.others.slice(0, 12).map((o, i) => (
              <span key={o}>
                {i > 0 && ", "}
                {kind === "file" && canLook("account", o) ? (
                  <button type="button" className="underline decoration-neutral-600 decoration-dotted underline-offset-4 hover:decoration-neutral-200" onClick={() => show({ kind: "account", value: o })}>{o}</button>
                ) : (
                  o
                )}
              </span>
            ))}
            {a.others.length > 12 && ` and ${a.others.length - 12} more`}
          </p>
        </Part>
      )}
      {a && count === 0 && seen?.length === 0 && <p className="text-neutral-400">Falcon has nothing else on this {kind}.</p>}
      <CopyValue value={value} what={kind === "file" ? "SHA-256" : "name"} />
    </div>
  );
}

function HostLook({ id }: { id: string }) {
  const host = useGet<HostResult>(`/api/hosts/detail?${new URLSearchParams({ host: id, part: "host" })}`);
  const h = host.data && "host" in host.data ? host.data.host : null;
  const found = useGet<DetectionsResult>(h ? `/api/hosts/detail?${new URLSearchParams({ host: h.aid, part: "detections" })}` : null);
  const d = found.data && "open" in found.data ? found.data : null;
  const kinds = useMemo(() => {
    const by = new Map<string, { name: string; count: number; severity: number }>();
    for (const x of d?.open ?? []) {
      const k = by.get(x.name) ?? { name: x.name, count: 0, severity: x.severity };
      k.count++;
      by.set(x.name, k);
    }
    return [...by.values()];
  }, [d]);
  if (!host.data) return <Waiting error={host.error} retry={host.retry} />;
  if ("scope_pending" in host.data) return <NeedsAccess what="Hosts: read" />;
  if (!h) return <p className="text-sm text-neutral-400">No host with exactly this name has a Falcon sensor here.</p>;
  const facts = [h.os ?? h.platform, h.role, h.lastUser && `last signed in: ${h.lastUser}`, h.lastSeen && `seen ${ago(h.lastSeen)}`].filter(Boolean).join(" · ");
  return (
    <div className="space-y-6 text-sm">
      <p className="text-neutral-300">{facts}</p>
      <div className="grid grid-cols-2 gap-3">
        <StatTile label="Open detections" value={d ? d.openTotal.toLocaleString() : found.data || found.error ? "–" : "…"} sub={found.error ?? (found.data && "scope_pending" in found.data ? "Needs Alerts: read" : d?.recentTotal != null && d.recentTotal !== d.openTotal ? `${d.recentTotal.toLocaleString()} from the last 14 days` : undefined)} />
        <StatTile label="Network" value={h.status === "contained" ? "Isolated" : "Connected"} />
      </div>
      {kinds.length > 0 && (
        <Part title={d && d.openTotal > d.open.length ? `What's open, from the newest ${d.open.length}` : "What's open"}>
          <Kinds kinds={kinds} />
        </Part>
      )}
      <Link href={hostHref(h.hostname, h.aid) ?? "/hosts"} className={quietButton}>
        Open host page <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[13px] text-neutral-500">{title}</h3>
      {children}
    </section>
  );
}

function Hosts({ title, hosts, counted = false }: { title: string; hosts: LookHost[]; counted?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? hosts : hosts.slice(0, 8);
  return (
    <Part title={title}>
      <ul className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
        {shown.map((h) => {
          const href = hostHref(h.hostname, h.aid);
          return (
            <li key={h.aid ?? h.hostname} className="flex items-baseline justify-between gap-3 px-3 py-2">
              {href ? (
                <Link href={href} className="min-w-0 truncate text-neutral-100 underline-offset-4 hover:underline">{h.hostname ?? h.aid}</Link>
              ) : (
                <span className="min-w-0 truncate text-neutral-100">{h.hostname ?? h.aid}</span>
              )}
              <span className="shrink-0 text-xs text-neutral-500">{[counted && plural(h.count, "detection"), h.latest && ago(h.latest)].filter(Boolean).join(" · ")}</span>
            </li>
          );
        })}
      </ul>
      {hosts.length > shown.length && (
        <button type="button" className={`${smallButton} mt-2`} onClick={() => setAll(true)}>Show {hosts.length - shown.length} more</button>
      )}
    </Part>
  );
}

function Kinds({ kinds }: { kinds: Array<{ name: string; count: number; severity: number }> }) {
  return (
    <ul className="space-y-1.5">
      {kinds.slice(0, 8).map((k) => (
        <li key={k.name} className="flex items-baseline gap-2.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${severityBar(k.severity)}`} />
          <span className="min-w-0 break-words text-neutral-200">
            {k.name} {k.count > 1 && <span className="text-neutral-500">×{k.count}</span>}
          </span>
        </li>
      ))}
      {kinds.length > 8 && <li className="text-xs text-neutral-500">{plural(kinds.length - 8, "more kind")}</li>}
    </ul>
  );
}

function CopyValue({ value, what }: { value: string; what: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={smallButton}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => toast("Copied"),
          () => toast("Couldn't copy.", { kind: "error" }),
        )
      }
    >
      <Copy className="h-3.5 w-3.5" /> Copy {what}
    </button>
  );
}
