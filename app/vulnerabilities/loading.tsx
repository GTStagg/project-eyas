import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { SkeletonRows } from "@/components/ui";

// Shown while the server checks each host. On a large fleet the first load can
// take a minute or more, so it says so.
export default function Loading() {
  return (
    <AppShell title="Vulnerabilities">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHero eyebrow="Vulnerabilities" title="What to patch first, across every host." />
          <p role="status" className="text-sm text-neutral-400">
            Checking every host. The first load can take a minute or two on a large fleet.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-neutral-900" />
            ))}
          </div>
          <SkeletonRows rows={6} />
        </div>
      </main>
    </AppShell>
  );
}
