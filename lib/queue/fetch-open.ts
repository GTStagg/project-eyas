import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Detection } from "@/components/DetectionsTable";
import { fetchIdentityDetections } from "@/lib/identity/fetch-detections";
import type { IdentityDetection } from "@/lib/identity/detections";
import { parseConcatenatedJson } from "@/lib/mcp/parse";
import { mcpText } from "@/lib/mcp/text";
import type { RankInput } from "./rank";

// Open detections for the queue and the inbox.

export const WINDOW_DAYS = 14;
const ENDPOINT_LIMIT = 200;
const IDP_LIMIT = 50;

export async function fetchOpenEndpointDetections(
  client: Client,
  cutoffIso: string,
): Promise<Detection[]> {
  // Scope to ENDPOINT detections (product:'epp'). The unified Alerts API
  // backing falcon_search_detections returns every product type — endpoint,
  // ngsiem (correlation rules), idp, etc. Without this filter, tenants
  // with NGSIEM test rules or chatty correlation rules drown out the
  // endpoint queue.
  //
  // IDP detections come in via fetchOpenIdpDetections (open only, with the
  // policy-match noise dropped). NGSIEM correlation results live on /ngsiem.
  const filter =
    `product:'epp'+` +
    `created_timestamp:>'${cutoffIso}'+` +
    `status:['new','reopened','in_progress']`;
  const result = await client.callTool({
    name: "falcon_search_detections",
    arguments: {
      filter,
      limit: ENDPOINT_LIMIT,
      sort: "created_timestamp.desc",
    },
  });
  const text = mcpText(result.content);
  return parseConcatenatedJson<Detection>(text);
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

  if (items.length === 0) return [];

  // Normalize to the Detection shape so rankDetections can score uniformly.
  // The hostname slot on the synthetic device gets source_endpoint_host_name
  // (with .domain stripped) so the per-host concentration counter still
  // works across endpoint + identity rows on the same machine.
  return items.map((it) => {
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
  });
}
