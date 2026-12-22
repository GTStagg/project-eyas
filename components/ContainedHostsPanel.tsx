"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import HostRows from "@/components/HostRows";
import { EmptyRow, Notice, Section, SkeletonRows, smallButton } from "@/components/ui";

type ContainedHost = {
  device_id?: string;
  hostname?: string;
  platform_name?: string;
  os_product_name?: string;
  os_version?: string;
  rtr_state?: string;
  status?: string;
  last_seen?: string;
};

export default function ContainedHostsPanel({
  irEnabled,
}: {
  irEnabled: boolean;
}) {
  const [items, setItems] = useState<ContainedHost[] | null>(null);
  const [extrasDisabled, setExtrasDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/hosts/contained", { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error ?? "request failed");
      setExtrasDisabled(Boolean(j.extras_disabled));
      setItems(j.items as ContainedHost[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  if (extrasDisabled) {
    return null;
  }

  return (
    <Section
      id="contained"
      title="Isolated"
      count={items?.length}
      hint="Cut off from the network. IR takes a host through cleanup, checks and release."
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
        <EmptyRow>No hosts are isolated.</EmptyRow>
      ) : (
        <HostRows hosts={items} irEnabled={irEnabled} />
      )}
    </Section>
  );
}
