import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import BlueprintAdvisor from "@/components/BlueprintAdvisor";

export const dynamic = "force-dynamic";

export default function BlueprintPage() {
  return (
    <AppShell title="Blueprint">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Blueprint" title="How to build your own agentic SOC." />
          <BlueprintAdvisor />
        </div>
      </main>
    </AppShell>
  );
}
