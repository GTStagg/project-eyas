"use client";

// Keyboard behaviour every panel and drawer shares: focus goes in when it
// opens and back when it closes, Escape closes it, and Tab stays inside a modal
// one. A non-modal panel sits beside the page, so Tab may leave it and Escape
// only counts while focus is in it.

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

/** Open modals, the one in front last. Only that one takes keys. */
const front: RefObject<HTMLElement | null>[] = [];

export function useDialog(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, modal = true): void {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    // Deferred, so the panel is no longer inert.
    const id = window.setTimeout(() => {
      const el = ref.current;
      if (!el || el.contains(document.activeElement)) return;
      (el.querySelector<HTMLElement>("[data-autofocus]") ?? el).focus();
    }, 0);
    return () => {
      window.clearTimeout(id);
      // Only if nothing else has taken focus in the meantime.
      const at = document.activeElement;
      if (!at || at === document.body || ref.current?.contains(at)) before?.focus?.();
    };
  }, [open, ref]);

  useEffect(() => {
    if (!open) return;
    if (modal) front.push(ref);
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      // Something inside may have used the key already.
      if (!el || e.defaultPrevented) return;
      if (front.length > 0 && front[front.length - 1] !== ref) return;
      const at = document.activeElement;
      if (e.key === "Escape" && (modal || el.contains(at))) {
        e.preventDefault();
        close.current();
      } else if (e.key === "Tab" && modal) {
        const stops = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.getClientRects().length > 0);
        const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
        const next = e.shiftKey ? stops[stops.length - 1] : stops[0];
        if (!next) return e.preventDefault();
        if (el.contains(at) && at !== edge && !(e.shiftKey && at === el)) return;
        e.preventDefault();
        next.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (modal) front.splice(front.lastIndexOf(ref), 1);
    };
  }, [open, modal, ref]);
}
