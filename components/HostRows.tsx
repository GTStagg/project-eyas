"use client";

// The list of hosts used by search, at-risk and isolated on /hosts.

import { useState, type ReactNode } from "react";
import HostActionButtons from "./HostActionButtons";
import HostLink from "./HostLink";
import { quietButton } from "./ui";

export type HostRow = {
  device_id?: string;
  hostname?: string;
  platform_name?: string;
  os_product_name?: string;
  os_version?: string;
  rtr_state?: string;
  status?: string;
  product_type_desc?: string;
};

const FIRST = 8;

const STATUS: Record<string, string> = {
  contained: "Isolated",
  containment_pending: "Isolating",
  lift_containment_pending: "Being released",
};

export default function HostRows<T extends HostRow>({
  hosts,
  irEnabled,
  badge,
  meta,
}: {
  hosts: T[];
  irEnabled: boolean;
  badge?: (h: T) => ReactNode;
  meta?: (h: T) => string | null;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? hosts : hosts.slice(0, FIRST);
  return (
    <>
      <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
        {shown.map((h, i) => {
          const facts = [h.os_product_name ?? h.os_version ?? h.platform_name, meta?.(h)].filter(Boolean).join(" · ");
          return (
            <li key={h.device_id ?? h.hostname ?? i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3">
              <div className="min-w-0 flex-1 basis-52">
                <div className="flex flex-wrap items-center gap-2">
                  <HostLink host={h.hostname} aid={h.device_id} className="truncate text-[15px] font-medium text-neutral-50" />
                  {badge?.(h)}
                  {h.status && h.status !== "normal" && (
                    <span className="rounded-md bg-teal-950/70 px-1.5 py-0.5 text-xs text-teal-200">{STATUS[h.status] ?? h.status}</span>
                  )}
                </div>
                {facts && <div className="mt-0.5 truncate text-[13px] text-neutral-500">{facts}</div>}
              </div>
              <HostActionButtons host={h} irEnabled={irEnabled} />
            </li>
          );
        })}
      </ul>
      {hosts.length > FIRST && !all && (
        <button type="button" onClick={() => setAll(true)} className={`${quietButton} mt-2.5 w-full`}>
          Show all {hosts.length}
        </button>
      )}
    </>
  );
}
