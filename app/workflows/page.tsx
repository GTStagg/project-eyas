import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";

export default function WorkflowsPage() {
  return (
    <AppShell title="Workflows">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Workflows" title="Fusion SOAR automations and whether they're working." />
          <AgentReport
            main
            title="Workflow report"
            description="What's automated, what ran recently, and what failed."
            action="Write report"
            endpoint="/api/workflows"
            webhookTitle="Fusion SOAR posture"
            webhookSource="workflows"
          />
        </div>
      </main>
    </AppShell>
  );
}
