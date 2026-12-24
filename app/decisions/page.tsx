import AppShell from "@/components/AppShell";
import DecisionLog from "@/components/DecisionLog";

export const dynamic = "force-dynamic";

export default function DecisionsPage() {
  return (
    <AppShell title="Decision log">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <DecisionLog />
        </div>
      </main>
    </AppShell>
  );
}
