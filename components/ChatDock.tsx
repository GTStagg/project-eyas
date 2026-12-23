"use client";

// Global chat dock — a compact agent chat reachable from every page (the TopBar
// "Ask the agent" button opens it). One instance lives in AppProviders, so any page
// can prompt the agent without navigating to the full chat at `/`.
//
// It also knows what that page is about: useAskAbout() lets a page say what is
// on screen, and other pages fall back to their section.
//
// keepMounted keeps the ControlChatPanel alive while the dock is closed, so the
// transcript resumes on reopen (the persistent control-chat session).

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pageContext, type AskContext } from "@/lib/ask";
import SnackPanel from "./SnackPanel";
import { ControlChatPanel } from "./panels/ControlChatPanel";
import { quietButton } from "./ui";

type ChatDockApi = { isOpen: boolean; open: () => void; close: () => void; setContext: (c: AskContext | null) => void };

/** Wide enough for the page and the panel side by side (see globals.css). */
const BESIDE = "(min-width: 86rem)";

const Ctx = createContext<ChatDockApi | null>(null);

/** Open/close the global chat dock from anywhere under AppShell. No-ops if the
 *  provider isn't mounted (e.g. an isolated test render). */
export function useChatDock(): ChatDockApi {
  return useContext(Ctx) ?? { isOpen: false, open() {}, close() {}, setContext() {} };
}

/** Tell the Ask panel what is on screen. Pass null while it's loading. */
export function useAskAbout(context: AskContext | null): void {
  const { setContext } = useChatDock();
  const latest = useRef(context);
  latest.current = context;
  // The note grows as a page loads, so follow it as well as the subject.
  const id = context && `${context.key}|${context.note}`;
  useEffect(() => {
    setContext(latest.current);
    return () => setContext(null);
  }, [id, setContext]);
}

export default function ChatDockProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<AskContext | null>(null);

  // Beside the page, Ask stays open from one page to the next. Over it, a link
  // means wanting to see the page. The conversation stays either way.
  useEffect(() => {
    if (pathname === "/" || !window.matchMedia(BESIDE).matches) setOpen(false);
  }, [pathname]);

  // Make room: the page moves over, and an open menu folds to icons on screens
  // where it would squeeze the page.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.ask = "open";
    const fold = window.matchMedia(BESIDE).matches && window.innerWidth < 1800 && root.dataset.nav !== "collapsed";
    if (fold) root.dataset.nav = "collapsed";
    return () => {
      delete root.dataset.ask;
      if (fold && root.dataset.nav === "collapsed") root.dataset.nav = "open";
    };
  }, [open]);

  const api = useMemo<ChatDockApi>(
    () => ({ isOpen: open, open: () => setOpen(true), close: () => setOpen(false), setContext }),
    [open],
  );
  const close = useCallback(() => setOpen(false), []);

  return (
    <Ctx.Provider value={api}>
      {children}
      <SnackPanel
        open={open}
        onClose={close}
        title="Ask the agent"
        subtitle="It asks before changing anything"
        footer={<Link href="/" className={quietButton}>Open full chat</Link>}
        modal={false}
        keepMounted
      >
        <ControlChatPanel context={context ?? pageContext(pathname)} />
      </SnackPanel>
    </Ctx.Provider>
  );
}
