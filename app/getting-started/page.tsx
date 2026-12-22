import AppShell from "@/components/AppShell";
import GettingStartedChecklist from "@/components/GettingStartedChecklist";

export const dynamic = "force-dynamic";

export default function GettingStartedPage() {
  return (
    <AppShell title="Setup checklist">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl">
          <GettingStartedChecklist />
        </div>
      </main>
    </AppShell>
  );
}
