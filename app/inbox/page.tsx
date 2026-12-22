import AppShell from "@/components/AppShell";
import InboxClient from "@/components/investigations/InboxClient";

export const dynamic = "force-dynamic";

export default function InboxPage() {
  return (
    <AppShell title="Inbox">
      <main className="flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <InboxClient />
      </main>
    </AppShell>
  );
}
