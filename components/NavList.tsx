"use client";

// The menu itself, shared by the desktop sidebar and the phone drawer.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { isNavActive, PINNED_ITEMS, type NavItem } from "@/lib/nav";
import { useNavGating } from "@/lib/hooks/useNavGating";

const STORE = "eyas-nav-open";
// Every page mounts its own shell, so these live outside the component to keep
// the menu still while moving between pages.
let openGroups: Set<string> | null = null;
let scrollTop = 0;

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function NavList() {
  const pathname = usePathname();
  const { visibleGroups } = useNavGating();
  const [open, setOpen] = useState<Set<string>>(() => openGroups ?? new Set(["Respond", "Look up"]));
  const ref = useRef<HTMLElement>(null);

  useBrowserLayoutEffect(() => {
    if (!openGroups) {
      try {
        const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as unknown;
        if (Array.isArray(saved)) {
          openGroups = new Set(saved.filter((x): x is string => typeof x === "string"));
          setOpen(openGroups);
        }
      } catch {
        /* first visit, or storage is off */
      }
    }
    if (ref.current) ref.current.scrollTop = scrollTop;
  }, []);

  const toggle = (label: string) => {
    const next = new Set(open);
    if (!next.delete(label)) next.add(label);
    openGroups = next;
    setOpen(next);
    try {
      localStorage.setItem(STORE, JSON.stringify([...next]));
    } catch {
      /* not remembered */
    }
  };

  return (
    <nav
      ref={ref}
      aria-label="Pages"
      onScroll={(e) => {
        scrollTop = e.currentTarget.scrollTop;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4"
    >
      <ul className="space-y-0.5">
        {PINNED_ITEMS.map((i) => (
          <NavLink key={i.href} item={i} active={isNavActive(i.href, pathname)} />
        ))}
      </ul>
      {visibleGroups.map((g) => {
        const holdsPage = g.items.some((i) => isNavActive(i.href, pathname));
        const expanded = open.has(g.label);
        // A closed group still shows the page you're on.
        const items = expanded ? g.items : g.items.filter((i) => isNavActive(i.href, pathname));
        return (
          <div key={g.label} className="mt-4">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggle(g.label)}
              className="group flex w-full items-center justify-between rounded-md px-2.5 py-1 text-[13px] text-neutral-500 transition-colors hover:text-neutral-200"
            >
              {g.label}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "" : "-rotate-90"}`} strokeWidth={2} />
            </button>
            {(expanded || holdsPage) && (
              <ul className="mt-0.5 space-y-0.5">
                {items.map((i) => (
                  <NavLink key={i.href} item={i} active={isNavActive(i.href, pathname)} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        title={item.description}
        aria-current={active ? "page" : undefined}
        className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
          active ? "bg-neutral-800/80 font-medium text-neutral-50" : "text-neutral-300 hover:bg-neutral-900 hover:text-neutral-50"
        }`}
      >
        {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand-600" />}
        <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-brand-600" : "text-neutral-500"}`} strokeWidth={1.75} />
        <span className="truncate">{item.label}</span>
      </Link>
    </li>
  );
}
