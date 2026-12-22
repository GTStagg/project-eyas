"use client";

import HostReportLink from "./HostReportLink";
import { endpointIrEligibility, IrChip } from "./irEligibility";

type Eligibility = {
  device_id?: string;
  hostname?: string;
  platform_name?: string;
  rtr_state?: string;
  product_type_desc?: string;
};

export default function HostActionButtons({
  host,
  irEnabled,
  size = "sm",
  showIr = true,
}: {
  host: Eligibility;
  irEnabled: boolean;
  size?: "sm" | "md";
  /** Surfaces that aren't detection-triage (e.g. the Shadow-AI fleet view)
   *  set this false to suppress the IR chip entirely — not even the greyed
   *  "set up IR" state belongs there. */
  showIr?: boolean;
}) {
  const hostnameRaw = host.hostname ?? "";

  // IR is always shown — live when eligible, greyed with a reason otherwise —
  // so its presence is predictable. Shared with /queue via irEligibility.
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {hostnameRaw && <HostReportLink host={hostnameRaw} />}
      {showIr && (
        <IrChip eligibility={endpointIrEligibility(host, irEnabled)} size={size} />
      )}
    </div>
  );
}
