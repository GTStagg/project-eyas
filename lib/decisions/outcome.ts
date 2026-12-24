// How an approved call turned out, as far as its own answer says. Pure.

type Obj = Record<string, unknown>;

export type CallOutcome =
  /** The call came back without an error. Nobody re-read Falcon afterwards. */
  | { status: "returned" }
  | { status: "partial" | "failed"; detail: string };

/** These only show a plan unless they're told to go ahead. */
const PREVIEWS_BY_DEFAULT: ReadonlySet<string> = new Set([
  "extras_rtr_run_patch",
  "extras_rtr_run_cleanup",
  "extras_teardown_project_eyas_managed",
]);

export const isPreview = (tool: string, input: Obj): boolean =>
  PREVIEWS_BY_DEFAULT.has(tool) ? input.dry_run !== false : input.dry_run === true;

const brief = (v: unknown): string => {
  const s = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v);
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 300 ? `${one.slice(0, 299)}…` : one;
};

const some = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === "number" ? v > 0 : false);

export function outcomeOf(content: string, isError: boolean): CallOutcome {
  if (isError) return { status: "failed", detail: brief(content) || "It returned an error." };
  let o: Obj;
  try {
    const p: unknown = JSON.parse(content);
    if (!p || typeof p !== "object" || Array.isArray(p)) return { status: "returned" };
    o = p as Obj;
  } catch {
    // Older incident response records keep only the start of a long answer.
    return /^\s*\{\s*"ok":\s*false/.test(content) ? { status: "failed", detail: brief(content) } : { status: "returned" };
  }
  if (o.ok === false || (o.error && o.ok === undefined)) return { status: "failed", detail: brief(o.error) || "It returned an error." };
  if (o.partial_success === true || o.partial_failure === true || some(o.failed) || some(o.failed_ids) || some(o.errors)) {
    return { status: "partial", detail: brief(o.error ?? o.errors ?? o.failed ?? o.failed_ids) || "Only part of it went through." };
  }
  return { status: "returned" };
}

const MAX_TEXT = 1000;
const MAX_LIST = 200;

/** What was asked for, small enough to keep for good. */
export function keepInput(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}… (${v.length} characters)` : v;
  if (!v || typeof v !== "object") return v;
  if (depth > 5) return "…";
  if (Array.isArray(v)) {
    const kept = v.slice(0, MAX_LIST).map((x) => keepInput(x, depth + 1));
    return v.length > MAX_LIST ? [...kept, `… ${v.length - MAX_LIST} more`] : kept;
  }
  return Object.fromEntries(Object.entries(v).slice(0, 100).map(([k, x]) => [k, keepInput(x, depth + 1)]));
}
