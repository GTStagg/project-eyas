"use client";

// Opens the spread map from anywhere. Apart from SpreadMap so that Quick look
// can open it and it can open Quick look.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { SpreadAnchor } from "@/lib/spread";

export type SpreadTarget = {
  anchor: SpreadAnchor;
  label: string;
  /** Chat instruction that has Claude work through it. */
  primer?: string;
};
type Value = { target: SpreadTarget | null; open: boolean; show: (t: SpreadTarget) => void; close: () => void };
const Ctx = createContext<Value>({ target: null, open: false, show: () => {}, close: () => {} });

export const useSpread = () => useContext(Ctx);

export default function SpreadProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<SpreadTarget | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  const show = useCallback((t: SpreadTarget) => {
    setTarget(t);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ target, open, show, close }), [target, open, show, close]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
