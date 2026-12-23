import AppShell from "@/components/AppShell";
import HostDetail from "@/components/HostDetail";
import { getRuntimeConfig } from "@/lib/config/runtime";

export const dynamic = "force-dynamic";

function decode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export default async function HostPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decode((await params).id);
  return (
    <AppShell title="Host">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <HostDetail key={id} id={id} irEnabled={Boolean(getRuntimeConfig().irQuarantineGroupId)} />
      </main>
    </AppShell>
  );
}
