import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { nativeSearchPayload } from "@/lib/mcp/native-payload";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { shortMeaning } from "@/lib/investigations/meaning";
import { EXPLOITED_FILTER } from "@/lib/vulnerabilities/signals";
import { groupFixes, type HostFix } from "./fixes";
import { OPEN_STATUS, windowStart } from "@/lib/queue/open";
import { pickByName, type HostRef } from "./host-ref";

// Everything the host page shows from Falcon. Three separate reads, so a slow
// or missing one doesn't hold up the rest. No model involved. The callers
// check every id and name that goes into a filter.

type Obj = Record<string, unknown>;
type Failed = { ok: false; error: string };
type NoAccess = { ok: true; scope_pending: true };
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export async function search(client: Client, tool: string, args: Obj): Promise<{ ok: true; items: Obj[]; total: number | null } | NoAccess | Failed> {
  const p = await nativeSearchPayload(client, tool, args);
  if (p.scope_pending === true) return { ok: true, scope_pending: true };
  if (p.ok !== true) return { ok: false, error: String(p.error ?? "Falcon didn't answer.") };
  return { ok: true, items: Array.isArray(p.items) ? p.items.filter(isObj) : [], total: typeof p.total === "number" ? p.total : null };
}

export type HostRecord = {
  aid: string;
  hostname?: string;
  platform?: string;
  os?: string;
  role?: string;
  status?: string;
  rtrState?: string;
  lastSeen?: string;
  firstSeen?: string;
  localIp?: string;
  externalIp?: string;
  domain?: string;
  agentVersion?: string;
  reducedFunctionality?: string;
  lastUser?: string;
};

export type HostResult =
  | {
      ok: true;
      host: HostRecord | null;
      others: Array<{ aid: string; lastSeen?: string }>;
      /** Hosts with a name like the one asked for, when none has exactly it. */
      similar: HostRecord[];
    }
  | NoAccess
  | Failed;

const toHost = (r: Obj): HostRecord => ({
  aid: String(r.device_id),
  hostname: str(r.hostname),
  platform: str(r.platform_name),
  os: str(r.os_product_name) ?? str(r.os_version),
  role: str(r.product_type_desc),
  status: str(r.status),
  rtrState: str(r.rtr_state),
  lastSeen: str(r.last_seen),
  firstSeen: str(r.first_seen),
  localIp: str(r.local_ip),
  externalIp: str(r.external_ip),
  domain: str(r.machine_domain),
  agentVersion: str(r.agent_version),
  reducedFunctionality: str(r.reduced_functionality_mode),
  lastUser: str(r.last_login_user),
});

/** A hostname can have several records, such as after a reinstall. The one
 *  seen most recently is shown and the rest are listed. */
export async function fetchHost(ref: HostRef): Promise<HostResult> {
  return withFalconMcpClient(async (client) => {
    const filter = "aid" in ref ? `device_id:'${ref.aid}'` : `hostname:'${ref.hostname}'`;
    const r = await search(client, "falcon_search_hosts", { filter, limit: 20, sort: "last_seen.desc" });
    if (!("items" in r)) return r;
    const rows = r.items
      .map(toHost)
      .filter((h) => h.aid !== "undefined")
      .sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
    const { exact, similar } = "aid" in ref ? { exact: rows, similar: [] } : pickByName(rows, ref.hostname);
    return {
      ok: true,
      host: exact[0] ?? null,
      others: exact.slice(1).map((h) => ({ aid: h.aid, lastSeen: h.lastSeen })),
      similar: exact.length ? [] : similar,
    };
  });
}

export type HostDetection = {
  id: string;
  name: string;
  severity: number;
  status: string;
  technique?: string;
  user?: string;
  cmdline?: string;
  filename?: string;
  sha256?: string;
  /** What this kind of detection means. */
  meaning?: string;
  createdAt?: string;
};

export type DetectionsResult =
  | { ok: true; open: HostDetection[]; openTotal: number; /** Of those, from the days Today covers. */ recentTotal: number | null; closedTotal: number | null }
  | NoAccess
  | Failed;

const CLOSED_DAYS = 30;

export async function fetchHostDetections(aid: string): Promise<DetectionsResult> {
  const cutoff = new Date(Date.now() - CLOSED_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const mine = `product:'epp'+device.device_id:'${aid}'`;
  return withFalconMcpClient(async (client) => {
    const [open, recent, closed] = await Promise.all([
      search(client, "falcon_search_detections", {
        filter: `${mine}+${OPEN_STATUS}`,
        limit: 50,
        sort: "created_timestamp.desc",
      }),
      search(client, "falcon_search_detections", { filter: `${mine}+${OPEN_STATUS}+created_timestamp:>'${windowStart()}'`, limit: 1 }),
      search(client, "falcon_search_detections", {
        filter: `${mine}+status:'closed'+created_timestamp:>'${cutoff}'`,
        limit: 1,
      }),
    ]);
    if (!("items" in open)) return open;
    const rows = open.items.flatMap((d): HostDetection[] => {
      const id = str(d.composite_id);
      if (!id) return [];
      return [
        {
          id,
          name: str(d.display_name) ?? str(d.name) ?? "Detection",
          severity: typeof d.severity === "number" ? d.severity : 0,
          status: str(d.status) ?? "new",
          technique: str(d.technique) ?? str(d.tactic),
          user: str(d.user_name),
          cmdline: str(d.cmdline)?.slice(0, 2000),
          filename: str(d.filename),
          sha256: str(d.sha256),
          meaning: shortMeaning(d.description),
          createdAt: str(d.created_timestamp),
        },
      ];
    });
    rows.sort((a, b) => b.severity - a.severity || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return {
      ok: true,
      open: rows,
      openTotal: open.total ?? rows.length,
      recentTotal: "items" in recent ? recent.total : null,
      closedTotal: "items" in closed ? closed.total : null,
    };
  });
}

export type VulnerabilitiesResult =
  | {
      ok: true;
      fixes: HostFix[];
      /** How many vulnerabilities `fixes` was worked out from, and whether
       *  there were more. */
      checked: number;
      partial: boolean;
      open: number | null;
      serious: number | null;
      exploited: number | null;
    }
  | NoAccess
  | Failed;

const SAMPLE = 200;

export async function fetchHostVulnerabilities(aid: string): Promise<VulnerabilitiesResult> {
  return withFalconMcpClient(async (client) => {
    const find = (extra: string, limit: number) =>
      search(client, "falcon_search_vulnerabilities", {
        filter: `aid:'${aid}'+status:'open'${extra}`,
        limit,
        facet: ["cve", "remediation"],
      });
    const [exploited, serious, open] = await Promise.all([
      find(`+${EXPLOITED_FILTER}`, SAMPLE),
      find("+cve.exprt_rating:['CRITICAL','HIGH']", SAMPLE),
      find("", 1),
    ]);
    if (!("items" in open)) return open;
    const rows = new Map<string, Obj>();
    for (const r of [exploited, serious]) {
      if ("items" in r) for (const row of r.items) rows.set(str(row.id) ?? String(rows.size), row);
    }
    return {
      ok: true,
      fixes: groupFixes([...rows.values()]),
      checked: rows.size,
      partial: [exploited, serious].some((r) => !("items" in r) || (r.total ?? 0) > r.items.length),
      open: open.total,
      serious: "items" in serious ? serious.total : null,
      exploited: "items" in exploited ? exploited.total : null,
    };
  });
}
