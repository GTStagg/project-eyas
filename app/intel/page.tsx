import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import IntelHuntPanel from "@/components/IntelHuntPanel";

export default function IntelPage() {
  return (
    <AppShell title="Adversaries">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Adversaries" title="Threat actors with evidence in your tenant." />
          <IntelHuntPanel />
          <AgentReport
            main
            title="Adversary report"
            description="Who has shown up in the last 90 days of detections and indicator matches, and what to do about it. If nobody has, it says so."
            action="Write report"
            endpoint="/api/intel"
            webhookTitle="Adversary exposure"
            webhookSource="intel"
          />
        </div>
      </main>
    </AppShell>
  );
}
