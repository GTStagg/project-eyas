"use client";

// What has to outlive a page change: toasts, the Ask panel's conversation and
// the list of things waiting for the operator.

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import ChatDockProvider from "./ChatDock";
import CommandPaletteProvider from "./CommandPalette";
import NeedsYouProvider from "./NeedsYou";
import ToastProvider from "./ToastProvider";

export default function AppProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Signed out: nothing to keep, and nothing from the last session stays.
  if (/^\/(login|register)(\/|$)/.test(pathname)) return children;
  return (
    <ToastProvider>
      <ChatDockProvider>
        <NeedsYouProvider>
          <CommandPaletteProvider>{children}</CommandPaletteProvider>
        </NeedsYouProvider>
      </ChatDockProvider>
    </ToastProvider>
  );
}
