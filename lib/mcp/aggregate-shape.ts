// Falcon's grouped counts, made easy to read. Pure.

import { detectFalconError, isScopeDenied, parseConcatenatedJson } from "./parse";

type Obj = Record<string, unknown>;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === "object") : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export type Bucket = {
  /** A name, or the start of the period in ms. */
  key: string;
  count: number;
  /** The answer of a min, max or distinct count. */
  value?: number;
  /** Nested groupings by the name they were asked for with. */
  sub: Record<string, { buckets: Bucket[]; rest: number }>;
};

export type Aggregate =
  | { ok: true; scope_pending?: false; buckets: Bucket[]; /** Detections in groups past the size asked for. */ rest: number }
  | { ok: true; scope_pending: true }
  | { ok: false; error: string };

function toBucket(b: Obj): Bucket {
  return {
    key: String(b.label ?? b.key_as_string ?? ""),
    count: num(b.count),
    ...(typeof b.value === "number" ? { value: b.value } : {}),
    sub: Object.fromEntries(list(b.sub_aggregates).map((s) => [String(s.name ?? ""), { buckets: list(s.buckets).map(toBucket), rest: num(s.sum_other_doc_count) }])),
  };
}

export function shapeAggregate(text: string): Aggregate {
  if (isScopeDenied(text)) return { ok: true, scope_pending: true };
  const parsed = parseConcatenatedJson<Obj>(text).flat() as Obj[];
  const error = detectFalconError(parsed);
  if (error) return { ok: false, error };
  const a = parsed.find((x) => x && typeof x === "object" && "buckets" in x);
  if (!a) return { ok: false, error: "Falcon's answer couldn't be read." };
  return { ok: true, buckets: list(a.buckets).map(toBucket), rest: num(a.sum_other_doc_count) };
}
