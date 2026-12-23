import AppShell from "@/components/AppShell";
import DetectionsTabs from "@/components/DetectionsTabs";
import PageHero from "@/components/PageHero";
import { SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <AppShell title="Detections">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHero eyebrow="Detections" title="The latest endpoint detections, open or closed." right={<DetectionsTabs current="/detections" />} />
          <SkeletonRows rows={8} />
        </div>
      </main>
    </AppShell>
  );
}
