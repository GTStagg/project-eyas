import AppShell from "@/components/AppShell";
import TodayClient from "@/components/investigations/TodayClient";
import { getRuntimeConfig } from "@/lib/config/runtime";

export const dynamic = "force-dynamic";

export default function TodayPage() {
  return (
    <AppShell title="Today">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <TodayClient irEnabled={Boolean(getRuntimeConfig().irQuarantineGroupId)} />
      </main>
    </AppShell>
  );
}
