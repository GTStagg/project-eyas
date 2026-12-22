import AppShell from "@/components/AppShell";
import InvestigationClient from "@/components/investigations/InvestigationClient";
import { getRuntimeConfig } from "@/lib/config/runtime";

export const dynamic = "force-dynamic";

export default async function InvestigationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const irEnabled = Boolean(getRuntimeConfig().irQuarantineGroupId);
  return (
    <AppShell title="Investigation">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <InvestigationClient key={id} id={id} irEnabled={irEnabled} />
      </main>
    </AppShell>
  );
}
