import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";

export default function BriefingPage() {
  return (
    <AppShell title="Daily briefing">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Daily briefing" title="One page on the state of security today, ready to share." />
          <AgentReport
            main
            title="Today's briefing"
            description="Incidents, detections, vulnerabilities and host health. Print it or send it to a webhook when it's done."
            action="Write briefing"
            endpoint="/api/briefing"
            webhookTitle="Falcon daily briefing"
            webhookSource="briefing"
          />
        </div>
      </main>
    </AppShell>
  );
}
