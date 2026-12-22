"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { LogOut } from "lucide-react";
import BrandMark from "./BrandMark";
import NavList from "./NavList";
import { BUILT_BY } from "./attribution";

/** Phone menu. Desktop uses NavRail. */
export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-black/60 transition-opacity duration-200 md:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <aside
        aria-label="Navigation menu"
        inert={!open}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-neutral-800 bg-neutral-950 transition-transform duration-200 ease-out md:hidden ${
          open ? "translate-x-0 shadow-2xl shadow-black/40" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-5 text-[15px] font-semibold tracking-tight text-neutral-50">
          <BrandMark size={22} />
          Eyas
        </div>
        <NavList />
        <div className="flex shrink-0 items-center justify-between border-t border-neutral-800 px-5 py-3 text-[13px] text-neutral-500">
          <span>Built by {BUILT_BY}</span>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="inline-flex items-center gap-1.5 text-neutral-300 hover:text-white">
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sign out
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}
