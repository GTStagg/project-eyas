import AgentReport from "@/components/AgentReport";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";

export default function AdversaryExposurePage() {
  return (
    <AppShell title="CVEs by adversary">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="CVEs by adversary" title="Which of your open CVEs are tied to a named threat actor." />
          <AgentReport
            main
            title="Adversary report"
            description="Checks your top critical and high CVEs against Falcon intelligence. Most CVEs have no named actor, and that doesn't make them safe."
            action="Write report"
            endpoint="/api/vulnerabilities/adversary-exposure"
            webhookTitle="Adversary-attributed CVE exposure"
            webhookSource="adversary-exposure"
          />
        </div>
      </main>
    </AppShell>
  );
}
