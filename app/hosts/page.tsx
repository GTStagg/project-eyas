import AppShell from "@/components/AppShell";
import AtRiskHostsPanel from "@/components/AtRiskHostsPanel";
import ContainedHostsPanel from "@/components/ContainedHostsPanel";
import HostGroupsPosturePanel from "@/components/HostGroupsPosturePanel";
import HostSearchPanel from "@/components/HostSearchPanel";
import HostsTablePanel from "@/components/HostsTablePanel";
import IrReadinessBanner from "@/components/IrReadinessBanner";
import PageHero from "@/components/PageHero";
import { getRuntimeConfig } from "@/lib/config/runtime";

export const dynamic = "force-dynamic";

export default function HostsPage() {
  const irEnabled = Boolean(getRuntimeConfig().irQuarantineGroupId);

  return (
    <AppShell title="Hosts">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-8">
          <PageHero eyebrow="Hosts" title="Find a host, or start with the ones at risk." />
          <HostSearchPanel irEnabled={irEnabled} />
          <IrReadinessBanner />
          <AtRiskHostsPanel irEnabled={irEnabled} />
          <ContainedHostsPanel irEnabled={irEnabled} />
          <HostsTablePanel />
          <HostGroupsPosturePanel />
        </div>
      </main>
    </AppShell>
  );
}
