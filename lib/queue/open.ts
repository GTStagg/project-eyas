import type { Detection } from "@/components/DetectionsTable";

// Which detections count as open, and how to read them so that no host goes
// missing: one noisy host can fill a "newest 200" search by itself. Pages are
// read side by side, which takes about as long as the slowest one. Past the
// limit, or when a page fails, further searches leave out the hosts already
// found, and every host then gets its own count and its most severe
// detections. Pure: the search is passed in (scripts/test-investigations.mjs).

export const WINDOW_DAYS = 14;
export const windowStart = (now = Date.now()): string => new Date(now - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

export const OPEN_STATUS = "status:['new','reopened','in_progress']";
export const UNDECIDED = "tags:!['true_positive','false_positive']";
/** The one definition of an open detection on Today, Detections and the timeline. */
export const openFilter = (since: string): string => `product:'epp'+created_timestamp:>'${since}'+${OPEN_STATUS}`;
/** Confirmed threats nobody has closed yet, however old. */
const CONFIRMED_OPEN = `${OPEN_STATUS}+tags:'true_positive'`;

const PAGE = 200;
const MAX_ROWS = 2000;
/** Past that: further searches, and hosts looked at one by one. The host ids
 *  travel in the filter, so the list can't grow without limit. */
const ROUNDS = 3;
const MAX_HOSTS = 60;
const PARALLEL = 8;
const SEVEREST = 25;
/** Rows kept for one host. Its counts still cover all of them. */
export const ROWS_PER_HOST = 50;

const AID = /^[0-9a-f]{32}$/;

export type Found = { rows: Detection[]; total: number | null };
export type Search = (filter: string, limit: number, sort: string, offset?: number) => Promise<Found>;

/** `missed`: how many there are beyond these, or null when that isn't known. */
export type Confirmed = { rows: Detection[]; missed: number | null };

export async function collectConfirmed(search: Search, product: "epp" | "idp"): Promise<Confirmed> {
  const page = (offset: number) => search(`product:'${product}'+${CONFIRMED_OPEN}`, PAGE, "created_timestamp.desc", offset).catch(() => null);
  const first = await page(0);
  if (!first) return { rows: [], missed: null };
  const offsets: number[] = [];
  for (let at = PAGE; at < Math.min(first.total ?? 0, MAX_ROWS); at += PAGE) offsets.push(at);
  const rows = new Map(first.rows.map((d) => [d.composite_id, d]));
  await eachOf(offsets, async (at) => {
    for (const d of (await page(at))?.rows ?? []) rows.set(d.composite_id, d);
  });
  return { rows: [...rows.values()], missed: first.total === null ? null : Math.max(0, first.total - rows.size) };
}

export type HostCount = { open: number; undecided: number };
export type OpenDetections = {
  rows: Detection[];
  /** Every open endpoint detection, whether or not it is in `rows`. */
  total: number;
  /** By sensor id. Missing for a host past the limit above. */
  hosts: Map<string, HostCount>;
  /** Open detections on hosts that aren't in `rows` at all. */
  elsewhere: number;
};

const aidOf = (d: Detection): string | null => {
  const v = d.device?.device_id?.toLowerCase();
  return v && AID.test(v) ? v : null;
};
const isDecided = (d: Detection) => {
  const tags = (d as { tags?: unknown }).tags;
  return Array.isArray(tags) && (tags.includes("true_positive") || tags.includes("false_positive"));
};

async function eachOf<T>(list: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await work(next);
    }),
  );
}

/** For each host its most severe undecided ones, then its newest, up to the
 *  limit for one host. */
function trim(rows: Detection[]): Detection[] {
  const newest = (a: Detection, b: Detection) => (b.created_timestamp ?? "").localeCompare(a.created_timestamp ?? "");
  const byHost = new Map<string, Detection[]>();
  const kept: Detection[] = [];
  for (const d of [...rows].sort(newest)) {
    const aid = aidOf(d);
    if (!aid) kept.push(d);
    else (byHost.get(aid) ?? byHost.set(aid, []).get(aid)!).push(d);
  }
  for (const list of byHost.values()) {
    if (list.length <= ROWS_PER_HOST) {
      kept.push(...list);
      continue;
    }
    const severe = new Set(list.filter((d) => !isDecided(d)).sort((a, b) => (b.severity ?? 0) - (a.severity ?? 0)).slice(0, SEVEREST));
    kept.push(...severe, ...list.filter((d) => !severe.has(d)).slice(0, ROWS_PER_HOST - severe.size));
  }
  return kept;
}

/** `alsoHosts`: sensor ids to check by name when not everything fits, such as
 *  hosts decided earlier that may have more open. */
export async function collectOpen(search: Search, since: string, alsoHosts: string[] = []): Promise<OpenDetections> {
  const base = openFilter(since);
  const rows = new Map<string, Detection>();
  const found = new Set<string>();
  const add = (list: Detection[]) => {
    for (const d of list) {
      const id = d.composite_id ?? d.id;
      if (!id) continue;
      if (!rows.has(id)) rows.set(id, d);
      const aid = aidOf(d);
      if (aid) found.add(aid);
    }
  };
  const without = (aids: Iterable<string>) => `${base}+device.device_id:!['${[...aids].join("','")}']`;

  const first = await search(base, PAGE, "created_timestamp.desc");
  add(first.rows);
  const total = first.total ?? first.rows.length;
  const hosts = new Map<string, HostCount>();

  let missed = false;
  const offsets: number[] = [];
  for (let at = PAGE; at < Math.min(total, MAX_ROWS); at += PAGE) offsets.push(at);
  await eachOf(offsets, async (at) => {
    const page = await search(base, PAGE, "created_timestamp.desc", at).catch(() => null);
    if (page) add(page.rows);
    else missed = true;
  });
  if (!missed && total <= MAX_ROWS) {
    for (const d of rows.values()) {
      const aid = aidOf(d);
      if (!aid) continue;
      const c = hosts.get(aid) ?? { open: 0, undecided: 0 };
      c.open += 1;
      if (!isDecided(d)) c.undecided += 1;
      hosts.set(aid, c);
    }
    return { rows: trim([...rows.values()]), total, hosts, elsewhere: 0 };
  }

  let complete = false;
  for (let i = 0; i < ROUNDS && found.size > 0 && found.size < MAX_HOSTS; i++) {
    const before = found.size;
    const more = await search(without(found), PAGE, "created_timestamp.desc").catch(() => null);
    if (!more) break;
    add(more.rows);
    complete = (more.total ?? more.rows.length) <= more.rows.length;
    // Nothing new: what is left has no host to leave out.
    if (complete || found.size === before) break;
  }

  const asked = complete ? [] : alsoHosts.map((a) => a.toLowerCase()).filter((a) => AID.test(a) && !found.has(a));
  const looked = [...found, ...new Set(asked)].slice(0, MAX_HOSTS);
  let elsewhere = 0;
  await Promise.all([
    eachOf(looked, async (aid) => {
      const mine = `${base}+device.device_id:'${aid}'`;
      // A host that can't be counted keeps what was already loaded.
      const [open, undecided] = await Promise.all([
        search(mine, 1, "created_timestamp.desc").catch(() => null),
        search(`${mine}+${UNDECIDED}`, SEVEREST, "severity.desc").catch(() => null),
      ]);
      if (undecided) add(undecided.rows);
      if (open?.total != null && undecided?.total != null) hosts.set(aid, { open: open.total, undecided: undecided.total });
    }),
    (async () => {
      if (complete || looked.length === 0) return;
      const rest = await search(without(looked), 1, "created_timestamp.desc").catch(() => null);
      // Hosts past the limit still show the rows that were loaded for them.
      const shown = [...rows.values()].filter((d) => !looked.includes(aidOf(d) ?? "")).length;
      elsewhere = Math.max(0, (rest?.total ?? 0) - shown);
    })(),
  ]);

  return { rows: trim([...rows.values()]), total, hosts, elsewhere };
}
