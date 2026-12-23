"use client";

import { useState } from "react";
import Sidebar from "./Sidebar";
import NavRail from "./NavRail";
import TopBar from "./TopBar";
import Footer from "./Footer";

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

  return (
    <div className={`flex bg-neutral-950 text-neutral-100 ${fullBleed ? "h-screen" : "min-h-screen"}`}>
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
