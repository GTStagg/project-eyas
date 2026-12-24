import {
  Activity,
  Ban,
  Boxes,
  Briefcase,
  Bug,
  DollarSign,
  FileLock2,
  FileText,
  Fingerprint,
  History,
  KeyRound,
  ListChecks,
  Lock,
  MessageSquare,
  Network,
  Radar,
  ScrollText,
  Search,
  Server,
  UserSearch,
} from "lucide-react";
import {
  AgentsIcon,
  AnalyticsIcon,
  DetectionsIcon,
  HomeIcon,
  HuntsIcon,
  InvestigationsIcon,
  LlmIcon,
  McpIcon,
  SettingsIcon,
  TasksIcon,
  WorkflowsIcon,
  type Icon,
} from "@/components/brandIcons";

export type NavItem = {
  href: string;
  label: string;
  /** Shown as a tooltip and searched by Ctrl+K, so it also carries the names
   *  people may know the page by. */
  description: string;
  icon: Icon;
};

export type NavGroup = {
  label: string;
  /** Shown when the menu is collapsed to icons. */
  icon: Icon;
  items: NavItem[];
};

/** Always at the top of the menu, never capability-gated. */
export const PINNED_ITEMS: NavItem[] = [
  {
    href: "/inbox",
    label: "Today",
    description: "What needs you now: open detections by host or person (inbox, home)",
    icon: HomeIcon,
  },
  {
    href: "/",
    label: "Chat",
    description: "Ask anything about your Falcon tenant",
    icon: MessageSquare,
  },
];

// Grouped by what the person is trying to do, most-used first. The order here
// is the order on screen.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Respond",
    icon: DetectionsIcon,
    items: [
      {
        href: "/queue",
        label: "Detections",
        description: "Every open detection, by priority or newest first (triage queue)",
        icon: DetectionsIcon,
      },
      {
        href: "/hosts",
        label: "Hosts",
        description: "Find a host, see which are at risk or isolated, start a response",
        icon: Server,
      },
      {
        href: "/cases",
        label: "Cases",
        description: "Filed cases with their alert and event evidence",
        icon: Briefcase,
      },
      {
        href: "/quarantine",
        label: "Quarantined files",
        description: "Files Falcon is holding, to release or delete",
        icon: FileLock2,
      },
      {
        href: "/ir-runs",
        label: "Response history",
        description: "Record of every incident response run from here (IR runs)",
        icon: History,
      },
    ],
  },
  {
    label: "Look up",
    icon: Search,
    items: [
      {
        href: "/pivot",
        label: "Indicator",
        description: "Look up a hash, IP, domain or URL everywhere (artifact pivot)",
        icon: Search,
      },
      {
        href: "/ngsiem",
        label: "Log search",
        description: "Search NGSIEM logs in plain English, or run a ready-made hunt (CQL)",
        icon: HuntsIcon,
      },
      {
        href: "/malquery",
        label: "MalQuery",
        description: "Find related files in CrowdStrike's malware collection",
        icon: Fingerprint,
      },
    ],
  },
  {
    label: "Threats",
    icon: InvestigationsIcon,
    items: [
      {
        href: "/vulnerabilities",
        label: "Vulnerabilities",
        description: "Open CVEs, what's being exploited, and what to patch first",
        icon: Bug,
      },
      {
        href: "/intel",
        label: "Adversaries",
        description: "Threat actors with evidence in your tenant (intel)",
        icon: UserSearch,
      },
      {
        href: "/intel-dossier",
        label: "Threat report",
        description: "Everything known about an actor, campaign or keyword (dossier)",
        icon: ScrollText,
      },
      {
        href: "/recon",
        label: "Leaked data",
        description: "Your domains and emails in breaches, dark web and paste sites (recon)",
        icon: Radar,
      },
      {
        href: "/shadow-ai",
        label: "AI use",
        description: "Unapproved AI tools and AI agent activity (shadow AI)",
        icon: LlmIcon,
      },
    ],
  },
  {
    label: "Protection",
    icon: Lock,
    items: [
      {
        href: "/prevention",
        label: "Prevention policies",
        description: "Which policies block, and which only detect",
        icon: Ban,
      },
      {
        href: "/identity",
        label: "Identity",
        description: "Risky accounts and identity detections",
        icon: KeyRound,
      },
      {
        href: "/discover",
        label: "Assets",
        description: "Devices, apps and accounts, including unmanaged ones (discover)",
        icon: Boxes,
      },
      {
        href: "/data-protection",
        label: "Data protection",
        description: "Data-loss policies: what's enforced and what's firing (DLP)",
        icon: Lock,
      },
      {
        href: "/correlation",
        label: "Correlation rules",
        description: "Detection rules that are stale, inactive or missing",
        icon: Network,
      },
      {
        href: "/workflows",
        label: "Workflows",
        description: "Fusion SOAR automations and their failures",
        icon: WorkflowsIcon,
      },
    ],
  },
  {
    label: "Reports",
    icon: AnalyticsIcon,
    items: [
      {
        href: "/briefing",
        label: "Daily briefing",
        description: "One-page security report to print or send",
        icon: FileText,
      },
      {
        href: "/decisions",
        label: "Decision log",
        description: "What the AI proposed, what you approved and what Falcon confirmed, to export (audit)",
        icon: ListChecks,
      },
      {
        href: "/scorecard",
        label: "Scorecard",
        description: "What's been done from here, and how your posture moved",
        icon: AnalyticsIcon,
      },
      {
        href: "/cost",
        label: "Cost",
        description: "Claude spend so far and projected for the month",
        icon: DollarSign,
      },
    ],
  },
  {
    label: "Settings",
    icon: SettingsIcon,
    items: [
      {
        href: "/config",
        label: "Settings",
        description: "Connections, credentials and recent changes (config)",
        icon: SettingsIcon,
      },
      {
        href: "/getting-started",
        label: "Setup checklist",
        description: "What's set up and what's left (getting started)",
        icon: TasksIcon,
      },
      {
        href: "/status",
        label: "Status",
        description: "Connection health and versions",
        icon: Activity,
      },
      {
        href: "/agent-toolbox",
        label: "Agent toolbox",
        description: "Every Falcon tool the agent can use",
        icon: McpIcon,
      },
      {
        href: "/blueprint",
        label: "Blueprint",
        description: "How to build an agentic SOC on eyas-mcp and Claude",
        icon: AgentsIcon,
      },
    ],
  },
];

/** Pages that belong to a menu entry without starting with its address. */
const ALSO: Record<string, string[]> = {
  "/inbox": ["/investigations/"],
  "/queue": ["/detections"],
};

export function isNavActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return (
    pathname === href ||
    pathname.startsWith(`${href}/`) ||
    (ALSO[href]?.some((p) => pathname.startsWith(p)) ?? false)
  );
}
