"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Waypoints } from "lucide-react";
import { reconstructPrimer, type Campaign, type CampaignType } from "@/lib/queue/campaigns";
import { buildPrimerHref } from "@/components/primerHandoff";
import HostLink from "./HostLink";
import { useSpread } from "./spreadContext";
import { Section, SeverityBadge, quietButton, smallButton } from "./ui";

const TYPE_LABEL: Record<CampaignType, string> = {
  shared_binary: "Same file",
  shared_command: "Same command",
  lateral_movement: "Same user moving between hosts",
};

const FIRST = 3;

function relativeAge(iso?: string): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.max(0, Math.floor(h * 60))}m`;
  if (h < 48) return `${Math.floor(h)}h`;
  return `${Math.floor(h / 24)}d`;
}

/** The same activity on two or more hosts. */
export default function CampaignsPanel({ campaigns }: { campaigns: Campaign[] }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  const spread = useSpread();
  return (
    <Section title="Linked across hosts" count={campaigns.length} hint="The same activity on more than one host, so work them together.">
      <ul className="divide-y divide-neutral-800 overflow-hidden rounded-xl border border-neutral-800">
        {(all ? campaigns : campaigns.slice(0, FIRST)).map((c) => (
          <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 py-3.5">
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-center gap-2">
                {c.severity_max_name && <SeverityBadge name={c.severity_max_name} />}
                <span className="text-[15px] font-medium text-neutral-50">
                  {TYPE_LABEL[c.type]} on {c.host_count} hosts
                </span>
                {c.uncontained_count > 0 && c.uncontained_count < c.host_count && (
                  <span className="text-[13px] text-amber-300">{c.uncontained_count} not isolated</span>
                )}
              </div>
              <p className="mt-1 truncate font-mono text-[13px] text-neutral-300" title={c.shared_artifact}>
                {c.artifact_label}
              </p>
              <p className="mt-1 text-[13px] text-neutral-500">
                {c.hosts.map((h, i) => (
                  <Fragment key={h.aid ?? h.hostname}>
                    {i > 0 && ", "}
                    <HostLink host={h.hostname} aid={h.aid} />
                    {h.contained && " (isolated)"}
                  </Fragment>
                ))}
                {" · "}
                {c.detection_count} detections, latest {relativeAge(c.latest_ts)} ago
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {c.spread && (
                <button type="button" onClick={() => spread.show({ anchor: c.spread!, label: c.artifact_label, primer: reconstructPrimer(c) })} title="Every host and account, in order" className={smallButton}>
                  <Waypoints className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Show spread
                </button>
              )}
              <button
                type="button"
                onClick={() => router.push(buildPrimerHref(reconstructPrimer(c)))}
                title="Claude builds the timeline and lists every affected host"
                className={smallButton}
              >
                <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                Reconstruct
              </button>
            </div>
          </li>
        ))}
      </ul>
      {campaigns.length > FIRST && !all && (
        <button type="button" onClick={() => setAll(true)} className={`${quietButton} mt-2.5 w-full`}>
          Show all {campaigns.length}
        </button>
      )}
    </Section>
  );
}
