import { withFalconMcpClient } from "@/lib/mcp/falcon-client";
import { detectFalconError, parseConcatenatedJson } from "@/lib/mcp/parse";
import { enrichRowsWithAdversary } from "@/lib/intel/adversary";
import AppShell from "@/components/AppShell";
import DetectionsTable, { type Detection } from "@/components/DetectionsTable";
import DetectionsTabs from "@/components/DetectionsTabs";
import PageHero from "@/components/PageHero";
import { Notice } from "@/components/ui";
import { mcpText } from "@/lib/mcp/text";

export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 50;

async function fetchDetections(
  limit: number,
): Promise<{ items: Detection[] } | { error: string }> {
  const attempt = async (): Promise<Detection[]> =>
    withFalconMcpClient(async (client) => {
      const result = await client.callTool({
        name: "falcon_search_detections",
        arguments: {
          // Endpoint detections only — see app/api/queue/route.ts for rationale.
          // Without this, NGSIEM correlation rules and IDP policy events fill
          // the page with noise that has no host attribution.
          filter: "product:'epp'",
          limit,
          sort: "created_timestamp.desc",
        },
      });
      const text = mcpText(result.content);
      const parsed = parseConcatenatedJson<Detection>(text);
      const upstreamErr = detectFalconError(parsed);
      if (upstreamErr) throw new Error(upstreamErr);
      parsed.sort((a, b) =>
        (b.created_timestamp ?? "").localeCompare(a.created_timestamp ?? ""),
      );
      // Resolve Falcon-native adversary attribution. One batched
      // falcon_search_actors call covers every distinct adversary_id
      // across the page; rows without correlation simply leave the
      // chip unset.
      await enrichRowsWithAdversary(client, parsed);
      return parsed;
    });

  try {
    return { items: await attempt() };
  } catch {
    try {
      return { items: await attempt() };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export default async function DetectionsPage() {
  const result = await fetchDetections(DEFAULT_LIMIT);

  return (
    <AppShell title="Detections">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHero
            eyebrow="Detections"
            title={`The latest ${DEFAULT_LIMIT} endpoint detections, open or closed.`}
            right={<DetectionsTabs current="/detections" />}
          />
          {"error" in result ? (
            <Notice tone="error">Falcon didn&apos;t return detections. Refresh to try again. ({result.error})</Notice>
          ) : (
            <DetectionsTable items={result.items} />
          )}
        </div>
      </main>
    </AppShell>
  );
}
