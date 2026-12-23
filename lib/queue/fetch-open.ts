import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Detection } from "@/components/DetectionsTable";
import { fetchIdentityDetections } from "@/lib/identity/fetch-detections";
import { shapeIdentityDetections, type IdentityDetection } from "@/lib/identity/detections";
import { nativeSearchPayload } from "@/lib/mcp/native-payload";
import { CONFIRMED_OPEN, WINDOW_DAYS, collectOpen, windowStart, type OpenDetections } from "./open";
import type { RankInput } from "./rank";

// Open detections for the queue and the inbox.

export { WINDOW_DAYS } from "./open";
const IDP_LIMIT = 50;

/** Open ENDPOINT detections (product:'epp'). The Alerts API returns every
 *  product, and a chatty correlation rule would otherwise drown them out.
 *  Identity detections come from fetchOpenIdpDetections and correlation-rule
 *  results live on /ngsiem. */
export async function fetchOpenEndpointDetections(client: Client, alsoHosts: string[] = []): Promise<OpenDetections> {
  return collectOpen(
    async (filter, limit, sort, offset) => {
      const p = await nativeSearchPayload(client, "falcon_search_detections", { filter, limit, sort, ...(offset && { offset }) });
      // No access reads as an empty list here. The page's own access check says so.
      if (p.scope_pending === true) return { rows: [], total: 0 };
      if (p.ok !== true) throw new Error(String(p.error ?? "Falcon didn't return the open detections."));
      return { rows: (p.items ?? []) as Detection[], total: typeof p.total === "number" ? p.total : null };
    },
    windowStart(),
    alsoHosts,
  );
}

export async function fetchOpenIdpDetections(client: Client): Promise<RankInput[]> {
  // Open identity detections from the native detection search, with Eyas's
  // rules on top (lib/identity/detections.ts): open status only, and the
  // "Policy rule match" enforcement noise (empty tactic) dropped. If the
  // tenant lacks Identity Protection scopes this returns [] silently — the
  // queue degrades to endpoint-only with no error surfaced to the user.
  let items: IdentityDetection[] = [];
  try {
    const payload = await fetchIdentityDetections(client, {
      hours: WINDOW_DAYS * 24,
      limit: IDP_LIMIT,
    });
    if (payload.ok === true && Array.isArray(payload.items)) {
      items = payload.items as IdentityDetection[];
    }
  } catch {
    items = [];
  }

  return items.map(fromIdentity);
}

/** Confirmed threats that are still open, the most severe first. They stay on
 *  Today past its window, so a real one can't age out before it's dealt with.
 *  An extra: if it fails, Today still has the ones from its window. */
export async function fetchConfirmedOpen(client: Client): Promise<RankInput[]> {
  const p = await nativeSearchPayload(client, "falcon_search_detections", { filter: CONFIRMED_OPEN, limit: 200, sort: "severity.desc" }).catch(() => null);
  const rows = p?.ok === true && Array.isArray(p.items) ? (p.items as Array<Detection & { product?: string }>) : [];
  return [
    ...rows.filter((r) => r.product !== "idp").map((r) => ({ ...r, source: "epp" as const })),
    ...shapeIdentityDetections(rows.filter((r) => r.product === "idp")).map(fromIdentity),
  ];
}

/** Normalize to the Detection shape so rankDetections can score uniformly.
 *  The hostname slot on the synthetic device gets source_endpoint_host_name
 *  (with .domain stripped) so the per-host concentration counter still
 *  works across endpoint + identity rows on the same machine. */
function fromIdentity(it: IdentityDetection): RankInput {
  const rawHost = it.source_endpoint_host_name ?? "";
  const shortHost = rawHost.split(".")[0]?.toUpperCase() || "";
  return {
    source: "idp" as const,
    composite_id: it.composite_id,
    id: it.id,
    severity: it.severity,
    severity_name: it.severity_name,
    display_name: it.display_name,
    description: it.description,
    created_timestamp: it.created_timestamp,
    status: it.status,
    tactic: it.tactic,
    technique: it.technique,
    user_name: it.user_name ?? it.source_account_name,
    device: shortHost
      ? { hostname: shortHost, platform_name: "Identity" }
      : undefined,
    falcon_host_link: it.falcon_host_link,
    tags: it.tags,
    // IDP-specific extras for UI rendering — typed as additional fields on
    // QueueRow downstream.
    idp_user_name: it.user_name ?? it.source_account_name,
    idp_source_account: it.source_account_name
      ? `${it.source_account_domain ?? ""}\\${it.source_account_name}`.replace(
          /^\\/,
          "",
        )
      : undefined,
    idp_source_endpoint: it.source_endpoint_host_name,
  } as RankInput;
}
