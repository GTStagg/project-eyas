import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import DetectionsTabs from "@/components/DetectionsTabs";
import IrReadinessBanner from "@/components/IrReadinessBanner";
import PageHero from "@/components/PageHero";
import QueueClient from "@/components/QueueClient";
import { getRuntimeConfig } from "@/lib/config/runtime";

export const dynamic = "force-dynamic";

export default function QueuePage() {
  const irEnabled = Boolean(getRuntimeConfig().irQuarantineGroupId);

  return (
    <AppShell title="Detections">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHero
            eyebrow="Detections"
            title="Open detections from the last 14 days, most urgent first."
            right={<DetectionsTabs current="/queue" />}
          />
          {irEnabled && <IrReadinessBanner />}
          <QueueClient irEnabled={irEnabled} />
          <AgentReport
            title="Summary of open detections"
            description="What to work first, what can wait, and what to tune."
            action="Write summary"
            endpoint="/api/queue/brief"
            webhookTitle="Triage brief"
            webhookSource="queue-brief"
          />
        </div>
      </main>
    </AppShell>
  );
}
