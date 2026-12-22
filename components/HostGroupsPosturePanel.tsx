import AgentReport from "@/components/AgentReport";

export default function HostGroupsPosturePanel() {
  return (
    <AgentReport
      title="Host group report"
      description="How each host group is protected, useful before rolling out patches in stages."
      endpoint="/api/host-groups"
      webhookTitle="Host group posture"
      webhookSource="host-groups"
    />
  );
}
