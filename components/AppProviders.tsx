"use client";

// What has to outlive a page change: toasts, the Ask panel's conversation and
// the list of things waiting for the operator.

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import ChatDockProvider from "./ChatDock";
import CommandPaletteProvider from "./CommandPalette";
import LookProvider from "./Look";
import NeedsYouProvider from "./NeedsYou";
import ShortcutsProvider from "./Shortcuts";
import SpreadPanel from "./SpreadMap";
import SpreadProvider from "./spreadContext";
import ToastProvider from "./ToastProvider";
import { notePage } from "./kept";

export default function AppProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => notePage(pathname), [pathname]);
  // Signed out: nothing to keep, and nothing from the last session stays.
  if (/^\/(login|register)(\/|$)/.test(pathname)) return children;
  return (
    <ToastProvider>
      <ChatDockProvider>
        <NeedsYouProvider>
          <ShortcutsProvider>
            <CommandPaletteProvider>
              <SpreadProvider>
                <LookProvider>
                  {children}
                  <SpreadPanel />
                </LookProvider>
              </SpreadProvider>
            </CommandPaletteProvider>
          </ShortcutsProvider>
        </NeedsYouProvider>
      </ChatDockProvider>
    </ToastProvider>
  );
}
