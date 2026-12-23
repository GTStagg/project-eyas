"use client";

import { useEffect, useState } from "react";
import Sidebar from "./Sidebar";
import NavRail from "./NavRail";
import TopBar from "./TopBar";
import Footer from "./Footer";
import { setPageTitle } from "./NeedsYou";

export default function AppShell({
  title,
  right,
  children,
  fullBleed,
}: {
  title?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  /** When true, children fill the viewport below the top bar (used by chat). */
  fullBleed?: boolean;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // The browser tab and a screen reader both name the page by this.
  useEffect(() => {
    if (title) setPageTitle(`${title} · Eyas`);
  }, [title]);

  return (
    <div className={`flex bg-neutral-950 text-neutral-100 ${fullBleed ? "h-screen" : "min-h-screen"}`}>
      <a
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          const to = document.querySelector<HTMLElement>("main, [data-main]");
          if (!to) return;
          to.tabIndex = -1;
          to.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-neutral-100 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-neutral-950"
      >
        Skip to content
      </a>
      <NavRail />
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sidebarOpen={sidebarOpen}
          onMenuClick={() => setSidebarOpen((o) => !o)}
          title={title}
          right={right}
        />
        {children}
        {!fullBleed && <Footer />}
      </div>
    </div>
  );
}
