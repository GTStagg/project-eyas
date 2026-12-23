"use client";

import { useEffect, useRef } from "react";

/** Single-letter shortcuts. They stay quiet while someone types, while a panel
 *  is on top (unless the page says that panel is its own) and with Ctrl, Alt or
 *  Cmd held. Return true for a key that was used. */
export function useLetters(onLetter: (key: string) => boolean, ownPanel = false): void {
  const latest = useRef({ onLetter, ownPanel });
  latest.current = { onLetter, ownPanel };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement;
      if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (!latest.current.ownPanel && (document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-hidden="true"])') || el.closest('[role="dialog"]'))) return;
      if (latest.current.onLetter(e.key.toLowerCase())) e.preventDefault();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);
}
