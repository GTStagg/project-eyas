"use client";

// Desktop menu: labelled by default, or a narrow strip of icons for people who
// want the width. The choice is stamped on <html> before paint (app/layout.tsx)
// so it never flickers.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { isNavActive, PINNED_ITEMS } from "@/lib/nav";
import { useNavGating } from "@/lib/hooks/useNavGating";
import BrandMark from "./BrandMark";
import NavList from "./NavList";

export function setNavCollapsed(collapsed: boolean) {
  document.documentElement.dataset.nav = collapsed ? "collapsed" : "open";
  try {
    localStorage.setItem("eyas-nav", collapsed ? "collapsed" : "open");
  } catch {
    /* not remembered */
  }
}

const iconButton =
  "flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-900 hover:text-neutral-100";

export default function NavRail() {
  const pathname = usePathname();
  const { visibleGroups } = useNavGating();
  return (
    <aside aria-label="Primary navigation" className="sticky top-0 z-30 hidden h-screen shrink-0 border-r border-neutral-800 bg-neutral-950 md:block">
      <div className="nav-open h-full w-56 flex-col">
        <div className="flex h-14 shrink-0 items-center justify-between pl-4 pr-2.5">
          <Link href="/inbox" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-neutral-50">
            <BrandMark size={22} />
            Eyas
          </Link>
          <button type="button" onClick={() => setNavCollapsed(true)} aria-label="Collapse menu" title="Collapse menu" className={iconButton}>
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <NavList />
        <form action="/api/auth/logout" method="post" className="shrink-0 border-t border-neutral-800 p-2.5">
          <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-neutral-400 transition-colors hover:bg-neutral-900 hover:text-neutral-100">
            <LogOut className="h-4 w-4 text-neutral-500" strokeWidth={1.75} />
            Sign out
          </button>
        </form>
      </div>

      <div className="nav-collapsed h-full w-14 flex-col items-center gap-1 py-2.5">
        <button type="button" onClick={() => setNavCollapsed(false)} aria-label="Expand menu" title="Expand menu" className={iconButton}>
          <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {PINNED_ITEMS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-label={label}
            title={label}
            className={`${iconButton} ${isNavActive(href, pathname) ? "bg-neutral-800/80 text-neutral-50" : ""}`}
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>
        ))}
        <div className="my-1.5 h-px w-6 bg-neutral-800" />
        {visibleGroups.map((g) => {
          const Icon = g.icon;
          return (
            <button
              key={g.label}
              type="button"
              onClick={() => setNavCollapsed(false)}
              aria-label={`Show ${g.label} pages`}
              title={g.label}
              className={`${iconButton} ${g.items.some((i) => isNavActive(i.href, pathname)) ? "bg-neutral-800/80 text-neutral-50" : ""}`}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          );
        })}
      </div>
    </aside>
  );
}
