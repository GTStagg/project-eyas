"use client";

// Everything waiting for the operator, on every page: approvals the agent is
// holding for, and finished investigations without a verdict.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { PendingApproval } from "@/lib/chat/approvals";
import ApprovalSummary from "./ApprovalSummary";
import { AlertsIcon } from "./brandIcons";
import { useChatDock } from "./ChatDock";
import SnackPanel from "./SnackPanel";
import { useToast } from "./ToastProvider";
import { canNotify, notify, notifyOn, setNotify } from "./notify";
import { primaryButton, quietButton } from "./ui";

type Decision = { id: string; title: string; headline: string | null };
type Waiting = { approvals: PendingApproval[]; decisions: Decision[] };

// Next.js writes its own title after a page mounts, so the page's name is kept
// here and put back by the observer below.
let pageTitle = "";
export function setPageTitle(title: string): void {
  pageTitle = title;
  document.title = title;
}

const POLL_MS = 6000;
const NOTHING: Waiting = { approvals: [], decisions: [] };

const Ctx = createContext<{ count: number; open: () => void }>({ count: 0, open() {} });

export default function NeedsYouProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const toast = useToast();
  const dock = useChatDock();
  const [waiting, setWaiting] = useState<Waiting>(NOTHING);
  const [open, setOpen] = useState(false);
  const count = waiting.approvals.length + waiting.decisions.length;

  const known = useRef<Set<string> | null>(null);
  const show = useCallback(() => setOpen(true), []);
  // An approval is already on screen in chat and in the open Ask panel.
  const inView = useRef(false);
  inView.current = pathname === "/" || dock.isOpen || open;

  const refresh = useCallback(async () => {
    const r = await fetch("/api/needs-you", { cache: "no-store", headers: { "x-eyas-background": "1" } }).catch(() => null);
    // Signed out, the request lands on the sign-in page.
    if (!r?.ok || r.redirected) return;
    const next = (await r.json().catch(() => null)) as Waiting | null;
    if (!next?.approvals) return;
    setWaiting(next);
    const before = known.current;
    known.current = new Set([...next.approvals.map((a) => a.toolUseId), ...next.decisions.map((d) => d.id)]);
    if (!before) return;
    if (next.approvals.some((a) => !before.has(a.toolUseId))) {
      notify("approval", "The agent is waiting for your approval.", show);
      if (!inView.current) toast("The agent is waiting for your approval.", { kind: "warn", ttl: 15_000, action: { label: "Review", onClick: show } });
    }
    if (next.decisions.some((d) => !before.has(d.id))) notify("decision", "An investigation is ready for your decision.", show);
  }, [show, toast]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible" || notifyOn()) void refresh();
    };
    tick();
    const t = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // Next.js sets the title again on navigation, so watch it instead of
  // writing it once.
  useEffect(() => {
    const apply = () => {
      const base = pageTitle || document.title.replace(/^\(\d+\) /, "");
      const want = count ? `(${count}) ${base}` : base;
      if (document.title !== want) document.title = want;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [count]);

  const api = useMemo(() => ({ count, open: show }), [count, show]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <SnackPanel open={open} onClose={() => setOpen(false)} title="Needs you" width="lg" footer={<NotifyToggle />}>
        {count === 0 && <p className="py-10 text-center text-sm text-neutral-400">Nothing is waiting for you.</p>}
        <div className="space-y-6">
          {waiting.approvals.map((a) => (
            <Approval key={a.toolUseId} a={a} onDone={refresh} />
          ))}
          {waiting.decisions.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-medium text-neutral-200">Ready for your decision</h2>
              <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
                {waiting.decisions.map((d) => (
                  <li key={d.id}>
                    <Link href={`/investigations/${d.id}`} onClick={() => setOpen(false)} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-neutral-900/70">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-neutral-50">{d.title}</span>
                        {d.headline && <span className="mt-0.5 line-clamp-2 text-sm text-neutral-400">{d.headline}</span>}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-neutral-600" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </SnackPanel>
    </Ctx.Provider>
  );
}

function Approval({ a, onDone }: { a: PendingApproval; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((a.expiresAt - now) / 1000));

  const answer = async (decision: "allow" | "deny") => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/chat/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolUseId: a.toolUseId, decision, sessionId: a.sessionId }),
      });
      const j = (await r.json().catch(() => null)) as { ok?: boolean } | null;
      if (!r.ok || !j?.ok) setError("It has expired or was already answered.");
    } catch {
      setError("Couldn't reach Eyas. Try again.");
    }
    setBusy(false);
    await onDone();
  };

  return (
    <section>
      <ApprovalSummary tool={{ name: a.toolName, input: a.input, verified: a.verified }} />
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-neutral-400 hover:text-neutral-200">Exact request</summary>
        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-neutral-900/60 p-3 font-mono text-xs text-neutral-300">
          {JSON.stringify(a.input, null, 2)}
        </pre>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={primaryButton} disabled={busy || left === 0} onClick={() => void answer("allow")}>
          Approve
        </button>
        <button type="button" className={quietButton} disabled={busy || left === 0} onClick={() => void answer("deny")}>
          Deny
        </button>
        <span className="text-xs text-neutral-500">
          Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </span>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-amber-300">{error}</p>}
    </section>
  );
}

function NotifyToggle() {
  const [state, setState] = useState<"on" | "off" | "blocked" | null>(null);
  useEffect(() => {
    if (canNotify()) setState(Notification.permission === "denied" ? "blocked" : notifyOn() ? "on" : "off");
  }, []);
  if (!state) return null;
  if (state === "blocked") {
    return <p className="text-sm text-neutral-500">Your browser is blocking notifications from Eyas. You can allow them in its site settings.</p>;
  }
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm text-neutral-300">
      <input
        type="checkbox"
        checked={state === "on"}
        onChange={(e) => void setNotify(e.target.checked).then(setState)}
        className="h-4 w-4 accent-brand-600"
      />
      Notify me on this computer while Eyas is open in a tab
    </label>
  );
}

export function NeedsYouButton() {
  const { count, open } = useContext(Ctx);
  return (
    <button
      type="button"
      onClick={open}
      aria-label={count ? `${count} waiting for you` : "Nothing is waiting for you"}
      className={`flex h-9 min-w-9 items-center justify-center gap-2 rounded-lg border px-2.5 text-sm font-medium transition-colors ${
        count
          ? "border-amber-700 bg-amber-950/50 text-amber-200 hover:border-amber-500"
          : "border-neutral-800 text-neutral-400 hover:border-neutral-700 hover:bg-neutral-900 hover:text-neutral-100"
      }`}
    >
      <AlertsIcon className="h-3.5 w-3.5" strokeWidth={2} />
      {count > 0 && (
        <span>
          {count}
          <span className="hidden lg:inline"> {count === 1 ? "needs" : "need"} you</span>
        </span>
      )}
    </button>
  );
}
