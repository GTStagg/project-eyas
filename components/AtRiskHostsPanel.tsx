"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import HostRows from "@/components/HostRows";
import { EmptyRow, Notice, Section, SeverityBadge, SkeletonRows, severityName, smallButton } from "@/components/ui";

type AtRiskHost = {
  device_id: string;
  hostname: string;
  platform_name?: string;
  os_product_name?: string;
  os_version?: string;
  rtr_state?: string;
  status?: string;
  product_type_desc?: string;
  detection_count_24h: number; // server-side field name, now 72h-window
  highest_severity: number;
  most_recent_detection_ts: string;
};

function relativeMinutes(ts: string): string {
  if (!ts) return "—";
  const ms = Date.now() - new Date(ts).getTime();
  if (Number.isNaN(ms)) return "—";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

export default function AtRiskHostsPanel({
  irEnabled,
}: {
  irEnabled: boolean;
}) {
  const [items, setItems] = useState<AtRiskHost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/hosts/at-risk", { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error ?? "request failed");
      setItems(j.items as AtRiskHost[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Section
      title="At risk"
      count={items?.length}
      hint="Detections in the last 72 hours, most severe first."
      right={
        <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh" className={smallButton}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      }
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !items ? (
        <SkeletonRows rows={4} />
      ) : items.length === 0 ? (
        <EmptyRow>No detections in the last 72 hours.</EmptyRow>
      ) : (
        <HostRows
          hosts={items}
          irEnabled={irEnabled}
          badge={(h) => <SeverityBadge name={severityName(h.highest_severity)} />}
          meta={(h) =>
            `${h.detection_count_24h} detection${h.detection_count_24h === 1 ? "" : "s"} · latest ${relativeMinutes(h.most_recent_detection_ts)}`
          }
        />
      )}
    </Section>
  );
}
