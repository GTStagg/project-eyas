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

/** Null when neither value can name a host. */
export function hostHref(hostname?: string | null, aid?: string | null): string | null {
  const ref = (aid && AID.test(aid) ? parseHostRef(aid) : null) ?? parseHostRef(hostname);
  return ref && `/hosts/${encodeURIComponent("aid" in ref ? ref.aid : ref.hostname)}`;
}
