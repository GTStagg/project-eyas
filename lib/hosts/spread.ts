import "server-only";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { aggregateDetections } from "@/lib/mcp/aggregate";
import { SPREAD_DAYS, SPREAD_GROUPS, SPREAD_HOSTS, shapeSpread, spreadFilter, type Spread, type SpreadAnchor } from "@/lib/spread";
import { search } from "./detail";

export type SpreadResult = { ok: true; spread: Spread } | { ok: true; scope_pending: true } | { ok: false; error: string };

/** Read-only and without a model. The caller has checked the anchor. */
export async function readSpread(anchor: SpreadAnchor): Promise<SpreadResult> {
  const since = new Date(Date.now() - SPREAD_DAYS * 86_400_000).toISOString();
  return withFalconMcpClient(async (client) => {
    const a = await aggregateDetections(client, {
      field: "device.device_id",
      type: "terms",
      size: SPREAD_HOSTS,
      filter: spreadFilter(anchor, since),
      sub_aggregates: SPREAD_GROUPS,
    });
    if (!a.ok) return a;
    if (a.scope_pending) return { ok: true, scope_pending: true };
    const spread = shapeSpread(anchor, a.buckets, a.rest);
    if (spread.hosts.length > 0) {
      const found = await search(client, "falcon_search_hosts", {
        filter: `device_id:[${spread.hosts.map((h) => `'${h.aid}'`).join(",")}]`,
        limit: SPREAD_HOSTS,
      }).catch(() => null);
      if (found?.ok && "items" in found) {
        const status = new Map(found.items.map((r) => [String(r.device_id).toLowerCase(), r.status]));
        for (const h of spread.hosts) if (typeof status.get(h.aid) === "string") h.isolated = status.get(h.aid) === "contained";
      }
    }
    return { ok: true, spread };
  });
}
