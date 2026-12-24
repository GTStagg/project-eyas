import "server-only";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { shapeAggregate, type Aggregate } from "./aggregate-shape";
import { mcpText } from "./text";

/** Counts detections in Falcon without reading them. The search filter works
 *  unchanged, and `sub_aggregates` nest. */
export async function aggregateDetections(client: Client, args: Record<string, unknown>): Promise<Aggregate> {
  const r = await client.callTool({ name: "falcon_aggregate_detections", arguments: args });
  return shapeAggregate(mcpText((r.content ?? []) as Array<{ type: string; text?: string }>));
}
