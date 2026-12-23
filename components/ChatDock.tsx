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

  // Following a link means wanting to see that page. The conversation stays.
  useEffect(() => setOpen(false), [pathname]);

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
        width="lg"
        keepMounted
      >
        <ControlChatPanel context={context ?? pageContext(pathname)} />
      </SnackPanel>
    </Ctx.Provider>
  );
}
