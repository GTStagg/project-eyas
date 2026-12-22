import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import ShadowAiPanel from "@/components/ShadowAiPanel";
import GuardianActivityCard from "@/components/GuardianActivityCard";

export const dynamic = "force-dynamic";

export default function ShadowAiPage() {
  return (
    <AppShell title="AI use">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-8">
          <PageHero eyebrow="AI use" title="Which AI tools people are using, and which aren't approved." />
          <GuardianActivityCard />
          <ShadowAiPanel />
        </div>
      </main>
    </AppShell>
  );
}
