"use client";

// Reusable right-side panel (slide-over drawer). Surfaces detail in place
// without navigating away. Modal by default; Ask is not, so the page beside it
// stays readable and usable.
// Modeled on ConversationList (right overlay) + Sidebar (slide transition).
//
// Always mounted so it can animate in/out; pointer-events are gated when closed.
// Backdrop z-40, panel z-50 — deliberately below toasts (z-[60]) so a "Copied"
// toast still shows over an open panel.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useDialog } from "./useDialog";

const BACKDROP = ["z-40", "z-[54]", "z-[56]"];
const PANEL = ["z-50", "z-[55]", "z-[57]"];

export default function SnackPanel({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "md",
  keepMounted = false,
  modal = true,
  level = 0,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** md ≈ 28rem (detail views); lg ≈ 40rem (interactive tools); xl ≈ 54rem (charts). */
  width?: "md" | "lg" | "xl";
  /** Keep children mounted while closed (panel just slides off-screen) so
   *  stateful bodies — e.g. the chat dock's transcript — survive close/reopen. */
  keepMounted?: boolean;
  /** False: no backdrop, and the page underneath keeps working. */
  modal?: boolean;
  /** Which panels it opens over: 1 the page's own, 2 the spread map too. */
  level?: 0 | 1 | 2;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Portal to <body> so the fixed overlay is never trapped by a transformed or
  // max-width ancestor (e.g. the dashboard's animate-fade-in-up container),
  // which would otherwise re-anchor `position: fixed` and shrink the backdrop.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useDialog(panelRef, open, onClose, modal);

  if (!mounted) return null;

  return createPortal(
    <>
      {modal && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 ${BACKDROP[level]} bg-black/70 backdrop-blur-sm transition-opacity duration-300 ${
            open ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
      )}

      {/* Panel */}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal={modal || undefined}
        aria-labelledby={titleId}
        aria-hidden={!open}
        inert={!open}
        tabIndex={-1}
        className={`fixed inset-y-0 right-0 flex ${
          modal ? `${PANEL[level]} max-w-[92vw]` : "z-[35] max-w-full"
        } ${width === "xl" ? "w-[54rem]" : width === "lg" ? "w-[40rem]" : "w-[28rem]"} flex-col [@media(max-height:30rem)]:overflow-y-auto border-l border-neutral-800 bg-neutral-950 outline-none! transition-transform duration-300 ease-out ${open ? "shadow-2xl shadow-black/50" : ""} ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        <div className="relative flex items-start justify-between gap-3 border-b border-neutral-800/80 px-5 py-4">
          <div className="min-w-0">
            <div id={titleId} className="truncate text-base font-semibold text-neutral-50">{title}</div>
            {subtitle ? (
              <div className="mt-0.5 truncate font-mono text-[12px] text-neutral-500">{subtitle}</div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="shrink-0 rounded-md border border-neutral-800 bg-neutral-950/40 p-1.5 text-neutral-400 transition-colors hover:border-neutral-600 hover:text-neutral-50"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 [@media(max-height:30rem)]:flex-none [@media(max-height:30rem)]:overflow-visible">{keepMounted || open ? children : null}</div>

        {footer ? (
          <div className="border-t border-neutral-800/80 px-5 py-3">{footer}</div>
        ) : null}
      </aside>
    </>,
    document.body,
  );
}
