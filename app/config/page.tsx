import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import AnthropicConfigCard from "@/components/AnthropicConfigCard";
import AidrConfigCard from "@/components/AidrConfigCard";
import KnowledgeBaseCard from "@/components/KnowledgeBaseCard";
import EnvironmentsManager from "@/components/EnvironmentsManager";
import IrQuarantineSetupCard from "@/components/IrQuarantineSetupCard";
import ShadowAiBannedSetupCard from "@/components/ShadowAiBannedSetupCard";
import ShadowAiSetupCard from "@/components/ShadowAiSetupCard";
import AuditLogViewer from "@/components/AuditLogViewer";
import { getActiveEnvironmentId, listEnvironments } from "@/lib/config/environments";
import { readAuditLog } from "@/lib/config/store";

export const dynamic = "force-dynamic";

export default async function ConfigPage() {
  const [environments, audit] = await Promise.all([
    Promise.resolve(listEnvironments()),
    readAuditLog(200),
  ]);
  const activeId = getActiveEnvironmentId();
  const gatewayOnly = process.env.ANTHROPIC_GATEWAY_ONLY === "true";

  return (
    <AppShell title="Settings">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHero eyebrow="Settings" title="Connections, incident response setup and what the agent knows. Everything stays on this device." />

          {/* Anthropic */}
          <AnthropicConfigCard gatewayOnly={gatewayOnly} />

          {/* Environments */}
          <EnvironmentsManager initial={environments} initialActiveId={activeId} />

          {/* AI Guard (AIDR) — per-environment guardrails for chat */}
          <AidrConfigCard />

          {/* Knowledge base — per-environment reference documents for the agent */}
          <KnowledgeBaseCard />

          {/* IR quarantine setup */}
          <IrQuarantineSetupCard />

          {/* Shadow-AI Banned setup (host group + per-platform policies + precedence) */}
          <ShadowAiBannedSetupCard />

          {/* Shadow-AI rule-group binding (Custom IOA corpus authoring + policy attach) */}
          <ShadowAiSetupCard />

          {/* Audit log */}
          <AuditLogViewer initial={audit} />
        </div>
      </main>
    </AppShell>
  );
}
