import { isBeingExploited, isRealFix } from "@/lib/vulnerabilities/signals";

// "What to patch first" on the host page. Pure (scripts/test-ask.mjs).

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** One thing to do, and what it takes care of. */
export type HostFix = { title: string; fixable: boolean; count: number; exploited: number; worst?: string };

const RATINGS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
/** Group by the update that closes them, most exploited first. What can't be
 *  fixed comes last, since it can't be patched. Pure. */
export function groupFixes(rows: Obj[]): HostFix[] {
  const groups = new Map<string, HostFix>();
  for (const r of rows) {
    const cve = isObj(r.cve) ? r.cve : {};
    const app = Array.isArray(r.apps) && isObj(r.apps[0]) ? r.apps[0] : {};
    const entities = isObj(r.remediation) && Array.isArray(r.remediation.entities) ? r.remediation.entities.filter(isObj) : [];
    const best = entities.find((e) => e.recommendation_type === "recommended") ?? entities[0];
    const fix = best && isRealFix({ title: str(best.title), action: str(best.action) }) ? (str(best.title) ?? str(best.action)) : undefined;
    const title = fix ?? str(app.product_name_version) ?? str(app.product_name_normalized) ?? "Unknown product";
    const key = `${fix ? "fix" : "none"}:${title}`;
    const g = groups.get(key) ?? { title, fixable: Boolean(fix), count: 0, exploited: 0 };
    g.count += 1;
    if (isBeingExploited(r as Parameters<typeof isBeingExploited>[0])) g.exploited += 1;
    const rating = str(cve.exprt_rating) ?? str(cve.severity);
    if (rating && RATINGS.indexOf(rating) > RATINGS.indexOf(g.worst ?? "")) g.worst = rating;
    groups.set(key, g);
  }
  const rank = (g: HostFix) => RATINGS.indexOf(g.worst ?? "");
  return [...groups.values()].sort(
    (a, b) => Number(b.fixable) - Number(a.fixable) || b.exploited - a.exploited || rank(b) - rank(a) || b.count - a.count,
  );
}
