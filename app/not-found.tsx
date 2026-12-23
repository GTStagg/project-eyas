import Link from "next/link";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { primaryButton } from "@/components/ui";

export default function NotFound() {
  return (
    <AppShell title="Page not found">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHero eyebrow="Page not found" title="It may have moved, or the link may be wrong." />
          <Link href="/inbox" className={primaryButton}>Go to Today</Link>
        </div>
      </main>
    </AppShell>
  );
}
