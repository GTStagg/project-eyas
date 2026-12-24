// How far one file, account or command reached: the hosts and accounts it was
// detected on, in order of first detection. Pure (scripts/test-spread.mjs).

import type { Bucket } from "@/lib/mcp/aggregate-shape";
import { parseLook } from "@/lib/look";
import { isBuiltIn } from "@/lib/windows-programs";

export const SPREAD_DAYS = 30;
export const SPREAD_HOSTS = 50;
export const SPREAD_ACCOUNTS = 20;

/** What links the hosts. More than one value when Falcon spells it more than
 *  one way: its filters mind capital letters. */
export type SpreadAnchor = { kind: "file" | "account" | "command"; values: string[]; /** Only for a command. */ technique?: string };

const MAX_VALUES = 5;
/** These go into an FQL filter, so quotes, backslashes, brackets and wildcards
 *  are refused, never escaped. */
const FILENAME = /^[\p{L}\p{N}_][\p{L}\p{N} ._@$+~()-]{0,254}$/u;
const TECHNIQUE = /^[\p{L}\p{N}][\p{L}\p{N} /.,:&()+-]{0,127}$/u;

/** Null when any part can't be looked up. */
export function parseSpread(kind: unknown, values: unknown[], technique?: unknown): SpreadAnchor | null {
  if (kind !== "file" && kind !== "account" && kind !== "command") return null;
  if (values.length === 0 || values.length > MAX_VALUES) return null;
  const clean = values.map((v) => (kind !== "command" ? parseLook(kind, v) : typeof v === "string" && FILENAME.test(v) ? v : null));
  if (clean.some((v) => v === null)) return null;
  const unique = [...new Set(clean as string[])];
  if (kind !== "command") return { kind, values: unique };
  return typeof technique === "string" && TECHNIQUE.test(technique) ? { kind, values: unique, technique } : null;
}

export function spreadQuery(a: SpreadAnchor): string {
  const q = new URLSearchParams({ kind: a.kind });
  a.values.forEach((v) => q.append("value", v));
  if (a.technique) q.set("technique", a.technique);
  return q.toString();
}

const FIELD = { file: "sha256", account: "user_name", command: "filename" };

export function spreadFilter(a: SpreadAnchor, since: string): string {
  const parts = [`product:'epp'`, `created_timestamp:>'${since}'`, `${FIELD[a.kind]}:[${a.values.map((v) => `'${v}'`).join(",")}]`];
  if (a.technique) parts.push(`technique:'${a.technique}'`);
  return parts.join("+");
}

const FIRST = { type: "min", field: "created_timestamp", name: "first" };
/** One question to Falcon: per host, when, who, what kind and which file. */
export const SPREAD_GROUPS = [
  FIRST,
  { type: "max", field: "created_timestamp", name: "last" },
  { type: "terms", field: "device.hostname", name: "name", size: 1 },
  { type: "terms", field: "filename", name: "file", size: 1 },
  { type: "terms", field: "tactic", name: "tactic", size: 20 },
  { type: "terms", field: "user_name", name: "user", size: SPREAD_ACCOUNTS, sub_aggregates: [FIRST] },
];

export type SpreadHost = {
  aid: string;
  hostname?: string;
  count: number;
  first: number;
  last: number;
  /** Falcon called some of it lateral movement. */
  lateral: boolean;
  /** People's accounts, by first detection. */
  accounts: string[];
  /** Some of it ran as the computer itself. */
  own: boolean;
  /** Null when Falcon couldn't say. */
  isolated: boolean | null;
};
export type SpreadAccount = { name: string; first: number; aids: string[] };
export type Spread = {
  hosts: SpreadHost[];
  accounts: SpreadAccount[];
  detections: number;
  /** Detections on hosts past the first SPREAD_HOSTS. */
  leftOut: number;
  /** A host had more accounts than were read. */
  moreAccounts: boolean;
  /** The program behind a file, and whether it comes with Windows. */
  file?: string;
  builtIn: boolean;
};

/** Every Windows computer has these, so they reach nowhere. */
const OWN = new Set(["system", "local service", "network service"]);

const time = (b: Bucket, name: string) => b.sub[name]?.buckets[0]?.value;

export function shapeSpread(anchor: SpreadAnchor, buckets: Bucket[], rest: number): Spread {
  const accounts = new Map<string, SpreadAccount>();
  const files = new Map<string, number>();
  let moreAccounts = false;
  const hosts = buckets.flatMap((b): SpreadHost[] => {
    const aid = b.key.toLowerCase();
    const first = time(b, "first");
    if (!/^[0-9a-f]{32}$/.test(aid) || !first) return [];
    const hostname = b.sub.name?.buckets[0]?.key || undefined;
    const file = b.sub.file?.buckets[0];
    if (file?.key) files.set(file.key.toLowerCase(), (files.get(file.key.toLowerCase()) ?? 0) + file.count);
    let own = false;
    const seen: Array<{ name: string; first: number }> = [];
    for (const u of b.sub.user?.buckets ?? []) {
      if (!u.key) continue;
      // SYSTEM's work is usually recorded under the computer's account, "HOST$".
      if (OWN.has(u.key.toLowerCase()) || (hostname && u.key.toLowerCase() === `${hostname.toLowerCase()}$`)) own = true;
      else seen.push({ name: u.key, first: time(u, "first") ?? first });
    }
    if ((b.sub.user?.rest ?? 0) > 0) moreAccounts = true;
    seen.sort((x, y) => x.first - y.first || x.name.localeCompare(y.name));
    for (const u of seen) {
      const a = accounts.get(u.name.toLowerCase()) ?? { name: u.name, first: u.first, aids: [] };
      a.first = Math.min(a.first, u.first);
      if (!a.aids.includes(aid)) a.aids.push(aid);
      accounts.set(u.name.toLowerCase(), a);
    }
    return [
      {
        aid,
        hostname,
        count: b.count,
        first,
        last: Math.max(first, time(b, "last") ?? first),
        lateral: (b.sub.tactic?.buckets ?? []).some((t) => t.key.toLowerCase() === "lateral movement"),
        accounts: seen.map((u) => u.name),
        own,
        isolated: null,
      },
    ];
  });
  hosts.sort((a, b) => a.first - b.first || (a.hostname ?? a.aid).localeCompare(b.hostname ?? b.aid));
  const file = anchor.kind === "command" ? anchor.values[0] : anchor.kind === "file" ? [...files].sort((a, b) => b[1] - a[1])[0]?.[0] : undefined;
  return {
    hosts,
    accounts: [...accounts.values()].sort((a, b) => a.first - b.first || a.name.localeCompare(b.name)),
    detections: buckets.reduce((n, b) => n + b.count, 0) + rest,
    leftOut: rest,
    moreAccounts,
    ...(file && { file }),
    builtIn: Boolean(file && isBuiltIn(file)),
  };
}

/** "3 h". Never less than a minute. */
export function took(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}
