import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { fail, ok, scopePending } from "@/lib/api/respond";
import { loadCases } from "@/lib/cases/load";
import { normalizeCase, type CaseRow } from "@/lib/cases/normalize";
import { caseSearch } from "@/lib/cases/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dashboard fetcher for Falcon Cases. No LLM: lib/cases/load.ts reads the
// newest cases within a time budget plus exact tenant-wide counts, and this
// route shapes them (the agent-path projection in lib/mcp/projections.ts is
// separate). A tenant without Cases:read gets the { ok, scope_pending } shape
// the other staged pages use.

// Operator-facing error copy. Raw upstream strings (500 bodies, FQL parse
// errors, endpoint names) are logged server-side, never rendered.
const CASES_ERROR_MESSAGE =
  "Couldn't load cases from Falcon right now. Refresh to try again; if it persists, check the Falcon connection on the status page.";
const CASES_TIMEOUT_MESSAGE =
  "Falcon is taking too long to return case details, so loading was stopped. Refresh to try again, or open Cases in the Falcon console.";

export async function GET() {
  try {
    const load = await withFalconMcpClient((client) => loadCases(caseSearch(client)));

    if (load.kind === "scope_pending") {
      return scopePending("The Falcon API client does not carry the Cases (Read) scope.");
    }
    if (load.kind === "timeout") {
      console.error("[cases] first page timed out");
      return fail(CASES_TIMEOUT_MESSAGE, 504);
    }
    if (load.kind === "error") {
      console.error("[cases] upstream Falcon error:", load.error);
      return fail(CASES_ERROR_MESSAGE, 502);
    }

    const items = load.rows
      .map(normalizeCase)
      .filter((c): c is CaseRow => c !== null)
      // Highest severity first among the newest cases, newest first within a
      // severity. Asking Falcon for severity order instead repeats and skips
      // rows between pages, because so many cases share a severity.
      .sort((a, b) => {
        if (b.severity !== a.severity) return b.severity - a.severity;
        const at = a.created_timestamp ? Date.parse(a.created_timestamp) : 0;
        const bt = b.created_timestamp ? Date.parse(b.created_timestamp) : 0;
        return bt - at;
      });

    return ok({ items, summary: load.counts, partial: load.partial });
  } catch (err) {
    console.error("[cases] failed:", err);
    return fail(CASES_ERROR_MESSAGE, 502);
  }
}
