"use client";

// Remembers how a list was left, so coming back to it (by Back, by Cancel or
// through the menu) shows the same rows at the same place while it refreshes.
// Held in memory only: a reload, an environment switch or signing out clears it.

import { useEffect, useLayoutEffect, useState } from "react";

const MAX_AGE = 30 * 60_000;
const kept = new Map<string, { value: unknown; at: number }>();

export function recall<T>(key: string): T | undefined {
  const k = kept.get(key);
  return k && Date.now() - k.at < MAX_AGE ? (k.value as T) : undefined;
}
export const keep = (key: string, value: unknown): void => void kept.set(key, { value, at: Date.now() });

/** useState that starts from how it was left. */
export function useKept<T>(key: string, initial: () => T) {
  const pair = useState<T>(() => recall<T>(key) ?? initial());
  const value = pair[0];
  useEffect(() => keep(key, value), [key, value]);
  return pair;
}

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Puts the page back where it was scrolled to, once its rows are there. */
export function useKeptScroll(key: string, ready: boolean): void {
  useBrowserLayoutEffect(() => {
    if (!ready) return;
    const at = recall<number>(`scroll:${key}`);
    // After the router's own scroll to the top.
    const id = at ? requestAnimationFrame(() => window.scrollTo(0, at)) : 0;
    const save = () => keep(`scroll:${key}`, window.scrollY);
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("scroll", save);
    };
  }, [key, ready]);
}

let current: string | null = null;
let previous: string | null = null;
export function notePage(path: string): void {
  if (path === current) return;
  previous = current;
  current = path;
}
/** The page before this one, if it was a page of Eyas in this visit. */
export const cameFrom = () => previous;
