"use client";

import { useEffect, useState } from "react";
import { keep, recall, useKeptScroll } from "./kept";
import { RefreshCw } from "lucide-react";
import QueueTable from "./QueueTable";
import CampaignsPanel from "./CampaignsPanel";
import { Notice, SkeletonRows, smallButton } from "./ui";
import type { QueueRow } from "@/lib/queue/rank";
import type { Campaign } from "@/lib/queue/campaigns";

type Meta = {
  window_days: number;
  total: number;
  epp: number;
  idp: number;
  top: number;
  active: number;
  stale: number;
  contained_overlay: number;
  elsewhere: number;
  campaigns?: number;
};

type Payload =
  | { ok: true; rows: QueueRow[]; campaigns?: Campaign[]; meta: Meta }
  | { ok: false; error: string };

type Loaded = Extract<Payload, { ok: true }> & { loadedAt: number };

export default function QueueClient({ irEnabled }: { irEnabled: boolean }) {
  // Coming back shows the same rows while they refresh.
  const [data, setData] = useState<Loaded | null>(() => recall<Loaded>("queue:data") ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/queue", { cache: "no-store" });
      const j = (await r.json()) as Payload;
      if (!j.ok) throw new Error(j.error);
      const next = { ...j, loadedAt: Date.now() };
      setData(next);
      keep("queue:data", next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  useKeptScroll("queue", data !== null);

  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <SkeletonRows rows={6} />;
  const { rows, campaigns, meta, loadedAt } = data;

  return (
    <div className="space-y-6">
      {error && <Notice>Couldn&apos;t refresh. {error}</Notice>}
      <div className="flex items-center justify-between gap-3 text-sm text-neutral-400">
        <p>
          {meta && (
            <>
              <strong className="font-semibold text-neutral-50">{meta.total.toLocaleString()}</strong> open
              {meta.idp > 0 && <>, {meta.idp} from identity</>}
              {meta.contained_overlay > 0 && <>. {meta.contained_overlay} {meta.contained_overlay === 1 ? "host is" : "hosts are"} isolated</>}
            </>
          )}
        </p>
        <div className="flex items-center gap-3">
          {!loading && <span className="hidden text-xs text-neutral-500 sm:inline">Updated {new Date(loadedAt).toLocaleTimeString()}</span>}
          <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh" className={smallButton}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
      {meta && meta.elsewhere > 0 && (
        <p className="text-sm text-amber-300">
          {meta.elsewhere.toLocaleString()} more {meta.elsewhere === 1 ? "is" : "are"} on hosts that didn&apos;t fit here. They show up as you work through these.
        </p>
      )}
      <p className="text-sm text-neutral-500">Triage and IR open in chat, and mark new detections as in progress in Falcon.</p>
      <QueueTable rows={rows} irEnabled={irEnabled}>
        {campaigns && campaigns.length > 0 && <CampaignsPanel campaigns={campaigns} />}
      </QueueTable>
    </div>
  );
}
