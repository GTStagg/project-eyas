import "server-only";

// What each kind of detection means, in Falcon's own words. Kept beside the
// detections, not in them: a detection is stored as evidence and read by the
// agent, and this is only for people.

const KEY = Symbol.for("eyas.detection-meanings");
type Known = { envId: string; text: Map<string, string> };
const g = globalThis as { [KEY]?: Known };
const MAX_KINDS = 1000;
const MAX_LENGTH = 280;

/** Whole sentences, as many as fit. */
export function shortMeaning(description: unknown): string | undefined {
  if (typeof description !== "string") return undefined;
  const all = description.trim().replace(/\s+/g, " ");
  if (all.length <= MAX_LENGTH) return all || undefined;
  const end = all.slice(0, MAX_LENGTH).lastIndexOf(". ");
  return end > 40 ? all.slice(0, end + 1) : `${all.slice(0, MAX_LENGTH - 1).trimEnd()}…`;
}

type Described = { display_name?: unknown; name?: unknown; description?: unknown };

export function rememberMeanings(envId: string, rows: Described[]): void {
  if (g[KEY]?.envId !== envId) g[KEY] = { envId, text: new Map() };
  const { text } = g[KEY]!;
  for (const r of rows) {
    const name = typeof r.display_name === "string" && r.display_name ? r.display_name : r.name;
    if (typeof name !== "string" || text.has(name) || text.size >= MAX_KINDS) continue;
    const meaning = shortMeaning(r.description);
    if (meaning && meaning !== name) text.set(name, meaning);
  }
}

/** Empty until detections have been read once since Eyas started. */
export function meaningsFor(envId: string, names: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (g[KEY]?.envId !== envId) return out;
  for (const n of names) {
    const m = g[KEY].text.get(n);
    if (m) out[n] = m;
  }
  return out;
}
