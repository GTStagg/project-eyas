// How a host is named in an address: its sensor id when the caller has it,
// otherwise its hostname. Pure, shared by links and the host page's API.

const AID = /^[0-9a-f]{32}$/i;
/** Rejects quotes, backslashes and wildcards: the name goes into an FQL filter. */
const HOSTNAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,252}$/;

export type HostRef = { aid: string } | { hostname: string };

export function parseHostRef(raw: string | null | undefined): HostRef | null {
  const v = (raw ?? "").trim();
  if (AID.test(v)) return { aid: v.toLowerCase() };
  return HOSTNAME.test(v) ? { hostname: v } : null;
}

/** Falcon matches part of a name, so its first answer can be another machine.
 *  Only the whole name opens a host. Anything else is offered as a choice. */
export function pickByName<T extends { hostname?: string }>(rows: T[], name: string): { exact: T[]; similar: T[] } {
  const same = (r: T) => r.hostname?.toLowerCase() === name.trim().toLowerCase();
  return { exact: rows.filter(same), similar: rows.filter((r) => !same(r)) };
}

/** Null when neither value can name a host. */
export function hostHref(hostname?: string | null, aid?: string | null): string | null {
  const ref = (aid && AID.test(aid) ? parseHostRef(aid) : null) ?? parseHostRef(hostname);
  return ref && `/hosts/${encodeURIComponent("aid" in ref ? ref.aid : ref.hostname)}`;
}
