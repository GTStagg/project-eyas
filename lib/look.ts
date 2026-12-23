// Quick look: where else a file, account or host shows up. Shared shapes and
// the pure parts (scripts/test-investigations.mjs).

export type LookKind = "file" | "account" | "host";
export type LookHost = { aid?: string; hostname?: string; count: number; latest?: string };
export type LookActivity = {
  /** Detections in Falcon, or null when it didn't say. */
  total: number | null;
  /** How many of them, newest first, everything below was worked out from. */
  read: number;
  open: number;
  truePositive: number;
  falsePositive: number;
  newest?: string;
  oldest?: string;
  hosts: LookHost[];
  kinds: Array<{ name: string; count: number; severity: number }>;
  /** Accounts for a file, files for an account. */
  others: string[];
};

const SHA256 = /^[0-9a-f]{64}$/i;
/** Goes into an FQL filter, so quotes, backslashes and wildcards are refused. */
const ACCOUNT = /^[\p{L}\p{N}_][\p{L}\p{N} ._@$+-]{0,127}$/u;

/** Null when it can't be looked up. "DOMAIN\name" is looked up as "name". */
export function parseLook(kind: "file" | "account", raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (kind === "file") return SHA256.test(v) ? v.toLowerCase() : null;
  const name = v.split("\\").pop()!;
  return ACCOUNT.test(name) ? name : null;
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export function summarizeLook(kind: "file" | "account", rows: Obj[], total: number | null): LookActivity {
  const hosts = new Map<string, LookHost>();
  const kinds = new Map<string, LookActivity["kinds"][number]>();
  const others = new Set<string>();
  const out = { open: 0, truePositive: 0, falsePositive: 0 };
  const times: string[] = [];
  for (const r of rows) {
    const device = (r.device ?? {}) as Obj;
    const aid = str(device.device_id);
    const hostname = str(device.hostname);
    const at = str(r.created_timestamp);
    if (at) times.push(at);
    const key = aid ?? hostname;
    if (key) {
      const h = hosts.get(key) ?? { aid, hostname, count: 0 };
      h.count++;
      if (at && (!h.latest || at > h.latest)) h.latest = at;
      hosts.set(key, h);
    }
    const name = str(r.display_name) ?? str(r.name) ?? "Detection";
    const k = kinds.get(name) ?? { name, count: 0, severity: 0 };
    k.count++;
    k.severity = Math.max(k.severity, typeof r.severity === "number" ? r.severity : 0);
    kinds.set(name, k);
    const other = str(kind === "file" ? r.user_name : r.filename);
    if (other) others.add(other);
    const tags = Array.isArray(r.tags) ? r.tags : [];
    if (r.status !== "closed") out.open++;
    if (tags.includes("true_positive")) out.truePositive++;
    else if (tags.includes("false_positive")) out.falsePositive++;
  }
  times.sort();
  return {
    ...out,
    total,
    read: rows.length,
    newest: times.at(-1),
    oldest: times[0],
    hosts: [...hosts.values()].sort((a, b) => b.count - a.count),
    kinds: [...kinds.values()].sort((a, b) => b.severity - a.severity || b.count - a.count),
    others: [...others],
  };
}
