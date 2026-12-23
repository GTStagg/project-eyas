"use client";

// The list of keyboard shortcuts, opened with "?" from any page.

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import SnackPanel from "./SnackPanel";
import { useLetters } from "./useLetters";

const Ctx = createContext<() => void>(() => {});
export const useShortcuts = () => useContext(Ctx);

export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-neutral-700 px-1.5 py-0.5 font-sans text-xs text-neutral-300">{children}</kbd>
);

const GROUPS: Array<{ title: string; keys: Array<[string[], string]> }> = [
  { title: "Anywhere", keys: [[["Ctrl", "K"], "Search, or ask a question"], [["?"], "Show this list"], [["Esc"], "Close a panel, or cancel"]] },
  {
    title: "Today",
    keys: [
      [["J"], "Next row"],
      [["K"], "Previous row"],
      [["Enter"], "Go to what you can do with a row"],
      [["O"], "Open its investigation, or its host"],
      [["I"], "Go to Investigate"],
      [["F"], "False positive"],
      [["T"], "True positive"],
      [["R"], "Remind me"],
    ],
  },
  {
    title: "Investigation",
    keys: [[["T"], "Choose true positive"], [["F"], "Choose false positive"], [["U"], "Back to Today"]],
  },
];

export default function ShortcutsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  useLetters((k) => {
    if (k !== "?") return false;
    setOpen(true);
    return true;
  });
  return (
    <Ctx.Provider value={show}>
      {children}
      <SnackPanel open={open} onClose={hide} title="Keyboard shortcuts">
        <div className="space-y-6">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h2 className="mb-2 text-sm font-medium text-neutral-200">{g.title}</h2>
              <dl className="divide-y divide-neutral-800 rounded-xl border border-neutral-800">
                {g.keys.map(([keys, does]) => (
                  <div key={does} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                    <dd className="order-1 text-neutral-300">{does}</dd>
                    <dt className="order-2 flex shrink-0 gap-1">{keys.map((k) => <Key key={k}>{k}</Key>)}</dt>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="text-sm text-neutral-500">A letter never changes anything by itself. You always confirm first.</p>
        </div>
      </SnackPanel>
    </Ctx.Provider>
  );
}
