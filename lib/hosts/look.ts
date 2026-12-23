import "server-only";
import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { summarizeLook, type LookActivity, type LookHost } from "@/lib/look";
import { search } from "./detail";

// Reads behind a quick look at a file or an account. No model. The caller has
// checked the value with parseLook.

const ROWS = 100;
const SIGN_IN_HOURS = 720;

export type LookResult =
  | {
      ok: true;
      /** Null without the permission to read detections. */
      activity: LookActivity | null;
      /** Hosts that ran the file, or where the account was the last to sign
       *  in. Null when Falcon couldn't say. */
      seen: LookHost[] | null;
      /** There may be more hosts than these. */
      seenMore: boolean;
    }
  | { ok: false; error: string };

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export async function lookUp(kind: "file" | "account", value: string): Promise<LookResult> {
  return withFalconMcpClient(async (client) => {
    const field = kind === "file" ? "sha256" : "user_name";
    const seenOn =
      kind === "file"
        ? search(client, "falcon_get_threatgraph_ran_on", { value, indicator_type: "sha256", limit: ROWS })
        : search(client, "falcon_get_user_endpoint_history", { user_name: value, hours: SIGN_IN_HOURS, limit: ROWS });
    const [detections, seen] = await Promise.all([
      search(client, "falcon_search_detections", { filter: `${field}:'${value}'`, limit: ROWS, sort: "created_timestamp.desc" }),
      seenOn.catch(() => null),
    ]);
    if (!detections.ok) return detections;
    let activity: LookActivity | null = null;
    if ("items" in detections) {
      const rows = detections.items.filter((r) => String(r[field] ?? "").toLowerCase() === value.toLowerCase());
      // A looser match than asked for makes Falcon's own count wrong.
      activity = summarizeLook(kind, rows, rows.length === detections.items.length ? detections.total : null);
    }
    if (!seen?.ok || !("items" in seen)) return { ok: true, activity, seen: null, seenMore: false };

    const hosts = new Map<string, LookHost>();
    for (const r of seen.items) {
      const aid = str(r.device_id);
      if (!aid || !/^[0-9a-f]{32}$/i.test(aid)) continue;
      const at = str(r.last_login_timestamp) ?? str(r.timestamp);
      const h = hosts.get(aid) ?? { aid, hostname: str(r.hostname), count: 0 };
      h.count++;
      if (at && (!h.latest || at > h.latest)) h.latest = at;
      hosts.set(aid, h);
    }
    // Threat Graph names devices by id only.
    const unnamed = [...hosts.values()].filter((h) => !h.hostname).map((h) => h.aid!);
    if (unnamed.length) {
      const named = await search(client, "falcon_search_hosts", { filter: `device_id:[${unnamed.map((a) => `'${a}'`).join(",")}]`, limit: ROWS }).catch(() => null);
      if (named?.ok && "items" in named) {
        for (const r of named.items) {
          const h = hosts.get(String(r.device_id));
          if (h) h.hostname = str(r.hostname);
        }
      }
    }
    return {
      ok: true,
      activity,
      seen: [...hosts.values()].sort((a, b) => (b.latest ?? "").localeCompare(a.latest ?? "")),
      seenMore: seen.items.length >= ROWS || (seen.total ?? 0) > seen.items.length,
    };
  });
}
