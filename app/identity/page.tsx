import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";

export default function IdentityPage() {
  return (
    <AppShell title="Identity">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Identity" title="Risky accounts, identity detections and how well they're covered." />
          <AgentReport
            main
            title="Identity report"
            description="Which accounts are most at risk, what's been detected, and where enforcement has gaps."
            action="Write report"
            endpoint="/api/identity"
            webhookTitle="Identity Protection posture"
            webhookSource="identity"
          />
        </div>
      </main>
    </AppShell>
  );
}
