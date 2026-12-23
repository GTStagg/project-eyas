"use client";

// Ctrl/Cmd+K: go to any page or investigation, look up an indicator or a host,
// or hand a question to the agent. Nothing here runs anything by itself.

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Fingerprint, FolderSearch, MessageSquare, Search, Server } from "lucide-react";
import type { Icon } from "./brandIcons";
import { PINNED_ITEMS } from "@/lib/nav";
import { useNavGating } from "@/lib/hooks/useNavGating";
import type { InboxItem } from "@/lib/investigations/types";
import { buildPrimerHref } from "./primerHandoff";

const Ctx = createContext<() => void>(() => {});
export const useCommandPalette = () => useContext(Ctx);

type Entry = { id: string; group: string; label: string; hint?: string; icon: Icon; href: string };

const INDICATOR = /^(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64}|(?:\d{1,3}\.){3}\d{1,3}|https?:\/\/\S+|(?:[a-z0-9-]+\.)+[a-z]{2,})$/i;
const HOSTNAME = /^[a-z0-9][a-z0-9._-]{2,62}$/i;

export default function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      {open && <Palette onClose={hide} />}
    </Ctx.Provider>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { visibleGroups } = useNavGating();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [investigations, setInvestigations] = useState<Entry[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const restore = useRef<Element | null>(null);

  useEffect(() => {
    restore.current = document.activeElement;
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
    return () => {
      if (restore.current instanceof HTMLElement) restore.current.focus();
    };
  }, []);

  const entries = useMemo(() => {
    const q = query.trim();
    const ql = q.toLowerCase();
    const pages: Entry[] = [
      ...PINNED_ITEMS.map((i) => ({ ...i, group: "Go to" })),
      ...visibleGroups.flatMap((g) => g.items.map((i) => ({ ...i, group: "Go to" }))),
    ].map((i) => ({ id: i.href, group: i.group, label: i.label, hint: i.description, icon: i.icon, href: i.href }));
    if (!q) return [...investigations.slice(0, 5), ...pages];
    const score = (e: Entry) => {
      const l = e.label.toLowerCase();
      return l.startsWith(ql) ? 0 : l.includes(ql) ? 1 : e.hint?.toLowerCase().includes(ql) ? 2 : 3;
    };
    const match = (list: Entry[]) => list.filter((e) => score(e) < 3).sort((a, b) => score(a) - score(b));
    const actions: Entry[] = [];
    if (INDICATOR.test(q)) {
      actions.push({ id: "pivot", group: "Look up", label: `Look up ${q}`, icon: Fingerprint, href: `/pivot?q=${encodeURIComponent(q)}` });
    } else if (HOSTNAME.test(q) && /[-\d]/.test(q)) {
      actions.push({ id: "host", group: "Look up", label: `Open host ${q}`, icon: Server, href: `/hosts/${encodeURIComponent(q)}` });
    }
    const ask: Entry = { id: "ask", group: "Ask", label: `Ask the agent: ${q}`, icon: MessageSquare, href: "" };
    return [...actions, ...match(investigations).slice(0, 6), ...match(pages).slice(0, 8), ask];
  }, [query, investigations, visibleGroups]);

  const active = Math.min(index, entries.length - 1);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    const href = e.id === "ask" ? buildPrimerHref(query.trim()) : e.href;
    // Chat reads a hand-off only when it loads.
    if (e.id === "ask" && pathname === "/") window.location.assign(href);
    else router.push(href);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="relative w-full max-w-xl overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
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
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setIndex((active + 1) % entries.length);
              else if (e.key === "ArrowUp") setIndex((active - 1 + entries.length) % entries.length);
              else if (e.key === "Enter" && !e.nativeEvent.isComposing) choose(entries[active]);
              else if (e.key === "Escape") onClose();
              else if (e.key !== "Tab") return;
              e.preventDefault();
            }}
            placeholder="Find a page, host or indicator, or ask a question"
            className="w-full bg-transparent py-4 text-[15px] text-neutral-100 outline-none! placeholder:text-neutral-500"
          />
        </div>
        <ul ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-2">
          {entries.map((e, i) => {
            const Icon = e.icon;
            return (
              <li key={`${e.group}-${e.id}`} role="presentation">
                {(i === 0 || entries[i - 1].group !== e.group) && (
                  <div role="presentation" className="px-2.5 pb-1 pt-2.5 text-xs text-neutral-500">{e.group}</div>
                )}
                <div
                  id={`palette-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => choose(e)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 ${i === active ? "bg-neutral-800/70" : ""}`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
                  <span className="shrink-0 truncate text-sm text-neutral-100">{e.label}</span>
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
