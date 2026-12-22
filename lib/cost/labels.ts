/** Plain names for where Claude was used. */
const SURFACE_LABEL: Record<string, string> = {
  chat: "Chat",
  briefing: "Daily briefing",
  investigate: "Host report",
  ngsiem: "Log search",
  "ngsiem-playbook": "Log search",
  "triage-vulns": "Patch plan",
  "triage-detections": "Detection triage",
  "queue-brief": "Shift summary",
  lookup: "Indicator lookup",
  intel: "Adversary report",
  "patch-plan": "Patch planning",
  "adversary-exposure": "CVEs by adversary",
  recon: "Leaked data",
  "host-groups": "Host groups",
  malquery: "MalQuery",
  workflows: "Workflow review",
  identity: "Identity review",
  "threat-graph": "Threat graph",
  quarantine: "Quarantine review",
  correlation: "Correlation rules",
  "data-protection": "Data protection",
  discover: "Asset review",
  "intel-dossier": "Threat report",
  investigation: "Investigation",
  "incident-report": "Incident report",
};

export function humanizeSurface(slug: string): string {
  const root = slug.split(":")[0];
  const known = SURFACE_LABEL[root];
  if (known) return known;
  const base = root.replace(/[-_]/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}
