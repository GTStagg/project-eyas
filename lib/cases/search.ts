import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CaseSearch } from "@/lib/cases/load";
import { mcpText } from "@/lib/mcp/text";

/** The live search behind loadCases / loadCaseCounts. */
export const caseSearch =
  (client: Client): CaseSearch =>
  async (args, timeoutMs) => {
    const result = await client.callTool(
      { name: "falcon_search_cases", arguments: args },
      undefined,
      { timeout: timeoutMs },
    );
    return mcpText(result.content);
  };
