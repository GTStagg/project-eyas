import { shapeNativePayload } from "@/lib/mcp/native-shape";

// Loads Falcon cases within a time budget.
//
// A case search returns whole case records, and Falcon takes far longer over
// cases that carry hundreds of alerts. One search for 200 cases can run past
// the 60 s client timeout, or come back as a server error, while the newest
// few arrive in under a second. Row count doesn't predict the time and running
// pages in parallel doesn't help, so this reads newest-first pages one after
// another and keeps what arrived when the budget ran out.
//
// Counts come from the search total of filtered one-row searches: exact for the
// whole tenant however many rows were loaded.

type Obj = Record<string, unknown>;

/** Runs falcon_search_cases and returns its text. Throws on timeout. */
export type CaseSearch = (args: Obj, timeoutMs: number) => Promise<string>;

export type CaseCounts = {
  total: number | null;
  open: number | null;
  unassigned: number | null;
  high_sev: number | null;
};

export type CaseLoad =
  | { kind: "ok"; rows: Obj[]; counts: CaseCounts; partial: boolean }
  | { kind: "scope_pending" }
  | { kind: "timeout" }
  | { kind: "error"; error: string };

export const CASE_BUDGET_MS = 8_000;
export const CASE_ROW_LIMIT = 200;
const COUNT_TIMEOUT_MS = 8_000;
// Not worth starting another page with less time than this.
const MIN_PAGE_MS = 1_000;
// The first page is small so there is something to show even when the newest
// cases are the slow ones.
const FIRST_PAGE = 5;
const PAGE = 25;

const COUNT_FILTERS: Record<keyof CaseCounts, string | undefined> = {
  total: undefined,
  open: "status:['new','in_progress','reopened']",
  // Verified live: the empty string matches cases with no assignee. `null` and
  // wildcards don't.
  unassigned: "assigned_to_name:''",
  high_sev: "severity:>=75",
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

// McpError code for a client-side request timeout (ErrorCode.RequestTimeout).
const isTimeout = (err: unknown) => (err as { code?: unknown } | null)?.code === -32001;

/** Exact tenant-wide counts. A count that couldn't be read is null, never 0. */
export async function loadCaseCounts(
  search: CaseSearch,
): Promise<{ counts: CaseCounts; scopePending: boolean; errors: string[] }> {
  const counts: CaseCounts = { total: null, open: null, unassigned: null, high_sev: null };
  const errors: string[] = [];
  let scopePending = false;
  await Promise.all(
    (Object.keys(COUNT_FILTERS) as Array<keyof CaseCounts>).map(async (key) => {
      const filter = COUNT_FILTERS[key];
      try {
        const res = shapeNativePayload(
          await search({ limit: 1, ...(filter ? { filter } : {}) }, COUNT_TIMEOUT_MS),
        );
        if (res.scope_pending) scopePending = true;
        else if (!res.ok) errors.push(`${key}: ${String(res.error)}`);
        else if (typeof res.total === "number") counts[key] = res.total;
        else errors.push(`${key}: no total in the response`);
      } catch (err) {
        errors.push(`${key}: ${message(err)}`);
      }
    }),
  );
  return { counts, scopePending, errors };
}

export async function loadCases(
  search: CaseSearch,
  { budgetMs = CASE_BUDGET_MS, now = Date.now }: { budgetMs?: number; now?: () => number } = {},
): Promise<CaseLoad> {
  const deadline = now() + budgetMs;
  const countsRead = loadCaseCounts(search);

  // Keyed by id: a case created while paging shifts the offsets, so a row can
  // come back twice.
  const rows = new Map<string, Obj>();
  let offset = 0;
  let partial = false;

  while (offset < CASE_ROW_LIMIT) {
    const remaining = deadline - now();
    if (offset > 0 && remaining < MIN_PAGE_MS) {
      partial = true;
      break;
    }
    const limit = Math.min(offset === 0 ? FIRST_PAGE : PAGE, CASE_ROW_LIMIT - offset);
    let failure: CaseLoad;
    try {
      const res = shapeNativePayload(
        await search(
          { limit, sort: "created_timestamp.desc", ...(offset ? { offset } : {}) },
          remaining,
        ),
      );
      if (res.ok && !res.scope_pending) {
        const items = res.items as Obj[];
        for (const item of items) if (typeof item.id === "string") rows.set(item.id, item);
        offset += limit;
        if (items.length < limit) break;
        continue;
      }
      failure = res.scope_pending
        ? { kind: "scope_pending" }
        : { kind: "error", error: String(res.error) };
    } catch (err) {
      failure = isTimeout(err) ? { kind: "timeout" } : { kind: "error", error: message(err) };
    }
    if (offset === 0) return failure;
    if (failure.kind === "error") console.error("[cases] later page failed:", failure.error);
    partial = true;
    break;
  }

  const { counts, errors } = await countsRead;
  if (errors.length) console.error("[cases] counts unavailable:", errors.join("; "));
  return { kind: "ok", rows: [...rows.values()], counts, partial };
}
