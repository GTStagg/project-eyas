"use client";

import { Menu, Search, X, MessageSquare } from "lucide-react";
import ThemeToggle from "./ThemeToggle";
import EnvironmentSwitcher from "./EnvironmentSwitcher";
import { useChatDock } from "./ChatDock";
import { useCommandPalette } from "./CommandPalette";
import { NeedsYouButton } from "./NeedsYou";

export default function TopBar({
  sidebarOpen,
  onMenuClick,
  title,
  right,
}: {
  sidebarOpen: boolean;
  onMenuClick: () => void;
  title?: string;
  right?: React.ReactNode;
}) {
  const chat = useChatDock();
  const openPalette = useCommandPalette();
  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-neutral-800 bg-neutral-950/85 backdrop-blur-xl">
      <div className="relative flex h-14 items-center justify-between gap-3 px-3 sm:px-4">
        {/* A title that doesn't fit wraps out of sight. */}
        <div className="flex h-9 min-w-9 flex-wrap items-center gap-x-3 overflow-hidden">
          <button
            type="button"
            onClick={onMenuClick}
            aria-label={sidebarOpen ? "Close menu" : "Open menu"}
            aria-expanded={sidebarOpen}
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-neutral-800 bg-neutral-950/40 text-neutral-300 transition-[border-color,background-color,color] duration-150 hover:border-neutral-700 hover:bg-neutral-900 hover:text-neutral-50 md:hidden"
          >
            <Menu
              className={`absolute h-4 w-4 transition-all duration-200 ${
                sidebarOpen ? "rotate-90 opacity-0" : "rotate-0 opacity-100"
              }`}
              strokeWidth={2}
            />
            <X
              className={`absolute h-4 w-4 transition-all duration-200 ${
                sidebarOpen ? "rotate-0 opacity-100" : "-rotate-90 opacity-0"
              }`}
              strokeWidth={2}
            />
          </button>
          {title ? (
            <div className="h-9 truncate text-[15px] font-medium leading-9 text-neutral-100 md:hidden">{title}</div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={openPalette}
          aria-label="Search or ask"
          aria-keyshortcuts="Control+K Meta+K"
          className="flex h-9 min-w-9 items-center justify-center gap-2.5 rounded-lg border border-neutral-800 bg-neutral-900/50 px-2.5 text-sm text-neutral-500 transition-colors hover:border-neutral-700 hover:text-neutral-300 lg:w-full lg:max-w-md lg:justify-start lg:px-3"
        >
          <Search className="h-4 w-4 shrink-0" strokeWidth={2} />
          <span className="hidden flex-1 text-left lg:inline">Search or ask</span>
          <kbd className="hidden font-sans text-xs text-neutral-600 lg:inline">Ctrl K</kbd>
        </button>

        <div className="flex items-center gap-2">
          <NeedsYouButton />
          <button
            type="button"
            onClick={() => chat.open()}
            aria-label="Ask the agent"
            className="flex h-9 items-center gap-2 rounded-lg border border-neutral-800 px-3 text-sm font-medium text-neutral-200 transition-colors hover:border-neutral-700 hover:bg-neutral-900"
          >
            <MessageSquare className="h-3.5 w-3.5" strokeWidth={2} />
            <span className="hidden sm:inline">Ask</span>
          </button>
          <EnvironmentSwitcher />
          <ThemeToggle />
          {right}
        </div>
      </div>
    </header>
  );
}
