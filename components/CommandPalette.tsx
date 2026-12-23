"use client";

// Ctrl/Cmd+K: go to any page or investigation, look up an indicator or a host,
// or hand a question to the agent. Nothing here runs anything by itself.

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Fingerprint, FolderSearch, Keyboard, Loader2, MessageSquare, Search, Server } from "lucide-react";
import type { Icon } from "./brandIcons";
import { PINNED_ITEMS } from "@/lib/nav";
import { useNavGating } from "@/lib/hooks/useNavGating";
import type { InboxItem } from "@/lib/investigations/types";
import { useShortcuts } from "./Shortcuts";
import { ago } from "./investigations/shared";
import { buildPrimerHref } from "./primerHandoff";

const Ctx = createContext<() => void>(() => {});
export const useCommandPalette = () => useContext(Ctx);

type Entry = { id: string; group: string; label: string; hint?: string; icon: Icon; href: string };

const INDICATOR = /^(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64}|(?:\d{1,3}\.){3}\d{1,3}|https?:\/\/\S+|(?:[a-z0-9-]+\.)+[a-z]{2,})$/i;
const HOSTNAME = /^[a-z0-9][a-z0-9._-]{2,62}$/i;
type FoundHost = { aid?: string; hostname?: string; os?: string; lastSeen?: string };

export default function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const before = useRef<Element | null>(null);
  const toggle = useCallback(() => {
    setOpen((o) => {
      if (!o) before.current = document.activeElement;
      return !o;
    });
  }, []);
  const show = useCallback(() => {
    before.current = document.activeElement;
    setOpen(true);
  }, []);
  const hide = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!open && before.current instanceof HTMLElement) before.current.focus();
  }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);
  return (
    <Ctx.Provider value={show}>
      {children}
      {open && <Palette onClose={hide} />}
    </Ctx.Provider>
  );
}

const key = (e: Entry) => `${e.group}-${e.id}`;

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { visibleGroups } = useNavGating();
  const [query, setQuery] = useState("");
  const showShortcuts = useShortcuts();
  /** The highlighted entry, by id: results that arrive late must not move it. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [hosts, setHosts] = useState<{ q: string; items: FoundHost[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [investigations, setInvestigations] = useState<Entry[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const entriesRef = useRef<Entry[]>([]);

  useEffect(() => {
    fetch("/api/inbox?local=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { items?: InboxItem[] }) =>
        setInvestigations(
          (j.items ?? []).flatMap(({ investigation: i }) =>
            i
              ? [{ id: i.id, group: "Investigations", label: i.title, hint: i.headline ?? i.phase, icon: FolderSearch, href: `/investigations/${i.id}` }]
              : [],
          ),
        ),
      )
      .catch(() => {});
  }, []);

  // Hosts come from Falcon, so wait for a pause in the typing and drop answers
  // to an older question.
  const typed = query.trim();
  const wantHosts = HOSTNAME.test(typed) && !INDICATOR.test(typed);
  useEffect(() => {
    setHosts(null);
    setSearching(wantHosts);
    if (!wantHosts) return;
    const stop = new AbortController();
    const t = window.setTimeout(() => {
      fetch(`/api/hosts/search?brief=1&q=${encodeURIComponent(typed)}`, { cache: "no-store", signal: stop.signal })
        .then((r) => r.json())
        .then((j: { items?: FoundHost[] }) => {
          const first = entriesRef.current[0];
          setHosts({ q: typed, items: j.items ?? [] });
          if (first && first.id !== "ask" && first.id !== "host") setChosen((c) => c ?? key(first));
          setSearching(false);
        })
        .catch(() => {
          if (!stop.signal.aborted) setSearching(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(t);
      stop.abort();
    };
  }, [typed, wantHosts]);

  const entries = useMemo(() => {
    const q = query.trim();
    const ql = q.toLowerCase();
    const pages: Entry[] = [
      ...PINNED_ITEMS.map((i) => ({ ...i, group: "Go to" })),
      ...visibleGroups.flatMap((g) => g.items.map((i) => ({ ...i, group: "Go to" }))),
    ].map((i) => ({ id: i.href, group: i.group, label: i.label, hint: i.description, icon: i.icon, href: i.href }));
    const keys: Entry = { id: "keys", group: "Help", label: "Keyboard shortcuts", icon: Keyboard, href: "" };
    if (!q) return [...investigations.slice(0, 5), ...pages, keys];
    const score = (e: Entry) => {
      const l = e.label.toLowerCase();
      return l.startsWith(ql) ? 0 : l.includes(ql) ? 1 : e.hint?.toLowerCase().includes(ql) ? 2 : 3;
    };
    const match = (list: Entry[]) => list.filter((e) => score(e) < 3).sort((a, b) => score(a) - score(b));
    const actions: Entry[] = [];
    if (INDICATOR.test(q)) {
      actions.push({ id: "pivot", group: "Look up", label: `Look up ${q}`, icon: Fingerprint, href: `/pivot?q=${encodeURIComponent(q)}` });
    } else if (hosts?.q === q && hosts.items.length > 0) {
      const same = (h: FoundHost) => h.hostname?.toLowerCase() === ql;
      for (const h of [...hosts.items].sort((a, b) => Number(same(b)) - Number(same(a)))) {
        if (!h.aid) continue;
        actions.push({
          id: `host:${h.aid}`,
          group: "Hosts",
          label: h.hostname ?? h.aid,
          hint: [h.os, h.lastSeen && `seen ${ago(h.lastSeen)}`].filter(Boolean).join(" · "),
          icon: Server,
          href: `/hosts/${h.aid}`,
        });
      }
    } else if (HOSTNAME.test(q) && /[-\d]/.test(q) && hosts?.q !== q) {
      actions.push({ id: "host", group: "Look up", label: `Look for host ${q}`, icon: Server, href: `/hosts/${encodeURIComponent(q)}` });
    }
    const ask: Entry = { id: "ask", group: "Ask", label: `Ask the agent: ${q}`, icon: MessageSquare, href: "" };
    return [...actions, ...match(investigations).slice(0, 6), ...match([...pages, keys]).slice(0, 8), ask];
  }, [query, investigations, visibleGroups, hosts]);
  entriesRef.current = entries;

  const active = Math.max(0, entries.findIndex((e) => key(e) === chosen));
  const go = (i: number) => setChosen(key(entries[(i + entries.length) % entries.length]));
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    if (e.id === "keys") return showShortcuts();
    const href = e.id === "ask" ? buildPrimerHref(query.trim()) : e.href;
    // Chat reads a hand-off only when it loads.
    if (e.id === "ask" && pathname === "/") window.location.assign(href);
    else router.push(href);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label="Search or ask" className="relative w-full max-w-xl overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-neutral-800 px-4">
          <Search className="h-4 w-4 shrink-0 text-neutral-500" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={entries.length ? `palette-${active}` : undefined}
            aria-label="Search or ask"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setChosen(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") go(active + 1);
              else if (e.key === "ArrowUp") go(active - 1);
              else if (e.key === "Enter" && !e.nativeEvent.isComposing) choose(entries[active]);
              else if (e.key === "Escape") onClose();
              else if (e.key !== "Tab") return;
              e.preventDefault();
            }}
            placeholder="Find a page, host or indicator, or ask a question"
            className="w-full bg-transparent py-4 text-[15px] text-neutral-100 outline-none! placeholder:text-neutral-500"
          />
          {searching && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-neutral-500" aria-hidden="true" />}
          <p role="status" className="sr-only">
            {searching ? "Looking for hosts" : hosts ? `${hosts.items.length} hosts found` : ""}
          </p>
        </div>
        <ul ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-2">
          {entries.map((e, i) => {
            const Icon = e.icon;
            return (
              <li key={key(e)} role="presentation">
                {(i === 0 || entries[i - 1].group !== e.group) && (
                  <div role="presentation" className="px-2.5 pb-1 pt-2.5 text-xs text-neutral-500">{e.group}</div>
                )}
                <div
                  id={`palette-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setChosen(key(e))}
                  onClick={() => choose(e)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 ${i === active ? "bg-neutral-800/70" : ""}`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
                  <span className="max-w-[70%] shrink-0 truncate text-sm text-neutral-100">{e.label}</span>
                  {e.hint && <span className="min-w-0 truncate text-sm text-neutral-500">{e.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
