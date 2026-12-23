import { reconstructPrimer, type Campaign, type CampaignType } from "@/lib/queue/campaigns";
import type { Detection } from "@/components/DetectionsTable";
import type { HostCount } from "@/lib/queue/open";
import { NEW_BONUS, type QueueRow } from "@/lib/queue/rank";
import type { RelatedCampaign, Subject, SubjectDetection } from "./types";

// Group ranked open detections into the things an operator actually decides
// about: one host, or one identity. Pure (scripts/test-investigations.mjs).

export const MAX_DETECTIONS_PER_SUBJECT = 25;
const MAX_THREATS = 20;
const AID = /^[0-9a-f]{32}$/i;

const clean = (v: unknown, max = 2000): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
};

const verdictTag = (tags: unknown): SubjectDetection["recorded"] =>
  Array.isArray(tags) ? (tags.includes("true_positive") ? "true_positive" : tags.includes("false_positive") ? "false_positive" : undefined) : undefined;

export function toDetection(row: Detection & { tags?: unknown }, id: string): Omit<SubjectDetection, "label"> {
  return {
    id,
    name: clean(row.display_name, 200) ?? clean(row.name, 200) ?? "Detection",
    severity: row.severity ?? 0,
    severityName: clean(row.severity_name, 40) ?? "Unknown",
    status: clean(row.status, 40) ?? "new",
    tactic: clean(row.tactic, 100),
    technique: clean(row.technique, 100),
    techniqueId: clean(row.technique_id, 40),
    cmdline: clean(row.cmdline),
    filename: clean(row.filename, 260),
    filepath: clean(row.filepath, 1000),
    sha256: clean(row.sha256, 64),
    user: clean(row.user_name, 200),
    disposition: clean(row.pattern_disposition_description, 300),
    createdAt: clean(row.created_timestamp, 40),
    recorded: verdictTag(row.tags),
  };
}

function identify(row: QueueRow, id: string): Pick<Subject, "key" | "kind" | "title" | "aid" | "hostname" | "user"> {
  const aid = row.device?.device_id;
  const hostname = clean(row.device?.hostname, 255);
  if (row.source === "epp" && aid && AID.test(aid)) {
    return { key: `host:${aid.toLowerCase()}`, kind: "host", title: hostname ?? "Unnamed host", aid: aid.toLowerCase(), hostname };
  }
  const user = clean(row.idp_user_name, 200) ?? clean(row.user_name, 200);
  if (row.source === "idp" && user) {
    return { key: `identity:${user.toLowerCase()}`, kind: "identity", title: user, user };
  }
  return {
    key: `detection:${id}`,
    kind: "detection",
    title: hostname ?? user ?? clean(row.display_name, 200) ?? "Detection",
    hostname,
    user,
  };
}

/** Rows must already be ranked, highest score first. `hosts` has the true
 *  counts for hosts with more open detections than were loaded. */
export function groupSubjects(rows: QueueRow[], hosts?: ReadonlyMap<string, HostCount>): Subject[] {
  const byKey = new Map<string, Subject>();
  const seen = new Set<string>();
  // Undecided ones first, so the cap never fills up with settled detections.
  const verdictOf = (r: QueueRow) => verdictTag((r as { tags?: unknown }).tags);
  const having = (v: SubjectDetection["recorded"]) => rows.filter((r) => verdictOf(r) === v);
  for (const row of [...having(undefined), ...having("true_positive"), ...having("false_positive")]) {
    // Only a composite id can be updated later, so a row without one is
    // useless here. /queue still lists it.
    const id = clean(row.composite_id, 500);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const who = identify(row, id);
    let s = byKey.get(who.key);
    if (!s) {
      s = {
        ...who,
        platform: clean(row.device?.platform_name, 60),
        contained: row.contained,
        score: row.score,
        severity: 0,
        severityName: "Unknown",
        reasons: row.reasons,
        detections: [],
        omitted: 0,
      };
      byKey.set(who.key, s);
    }
    const d = toDetection(row, id);
    // Confirming a threat doesn't make it go away: until it's closed it counts
    // as much as one nobody has looked at. A false positive never does.
    if (d.recorded === "true_positive") {
      s.confirmed = (s.confirmed ?? 0) + 1;
      const threats = (s.threats ??= []);
      const { name, tactic, user } = d;
      if (threats.length < MAX_THREATS && !threats.some((t) => t.name === name && t.tactic === tactic && t.user === user)) threats.push({ name, tactic, user });
      const score = row.score + (d.status === "in_progress" ? NEW_BONUS : 0);
      if (score >= s.score) {
        s.score = score;
        s.reasons = [...row.reasons.filter((r) => r !== "in progress" && !r.startsWith("new (")), "confirmed threat, still open"];
      }
    }
    if ((d.recorded !== "false_positive" && d.severity > s.severity) || s.severityName === "Unknown") {
      s.severity = d.severity;
      s.severityName = d.severityName;
    }
    if (d.createdAt && (!s.newestAt || d.createdAt > s.newestAt)) s.newestAt = d.createdAt;
    if (s.detections.length >= MAX_DETECTIONS_PER_SUBJECT) {
      s.omitted += 1;
      continue;
    }
    const host = who.kind === "host" ? undefined : clean(row.device?.hostname, 255);
    s.detections.push({ label: `D${s.detections.length + 1}`, ...d, ...(host && { host }) });
  }
  for (const s of byKey.values()) {
    const count = s.aid && hosts?.get(s.aid);
    if (!count) continue;
    s.omitted = Math.max(s.omitted, count.open - s.detections.length);
    s.undecided = count.undecided;
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score);
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** What makes two investigations comparable. An exact command line is a strong
 *  match. A file hash alone isn't (every PowerShell attack shares one), so it
 *  only counts together with the technique. */
export function fingerprints(subject: Subject): string[] {
  const out = new Set<string>();
  for (const d of subject.detections) {
    if (d.cmdline && d.cmdline.length >= 12) out.add(`cmd:${norm(d.cmdline)}`);
    const technique = d.techniqueId ?? d.technique;
    if (d.sha256 && technique) out.add(`file:${d.sha256.toLowerCase()}|${norm(technique)}`);
  }
  return [...out].slice(0, 50);
}

const CAMPAIGN_BASIS: Record<CampaignType, RelatedCampaign["basis"]> = {
  shared_binary: "file",
  shared_command: "command",
  lateral_movement: "user",
};

/** Older ones are still undecided, past what the latest investigation covered.
 *  `known` are the ids it covered, `landed` whether Falcon has its verdict. */
export function hasLeftover(subject: Subject, known: ReadonlySet<string>, since: number, landed = false): boolean {
  const undecided = subject.detections.filter((d) => !d.recorded);
  if (undecided.some((d) => !known.has(d.id) && !(Date.parse(d.createdAt ?? "") > since))) return true;
  // Everything listed is decided in Falcon, so whatever is still counted isn't.
  if (landed && undecided.length === 0) return (subject.undecided ?? 0) > 0;
  // All the listed ones are known, but there are more than it could have covered.
  return undecided.every((d) => known.has(d.id)) && (subject.undecided ?? 0) > known.size;
}

/** Programs that come with Windows. Two hosts running one of these says
 *  nothing by itself. */
const BUILT_IN = new Set(
  ("powershell.exe pwsh.exe cmd.exe rundll32.exe regsvr32.exe mshta.exe wscript.exe cscript.exe reg.exe net.exe net1.exe " +
    "wmic.exe schtasks.exe certutil.exe bitsadmin.exe svchost.exe explorer.exe services.exe lsass.exe msiexec.exe sc.exe " +
    "taskkill.exe whoami.exe vssadmin.exe wevtutil.exe wmiprvse.exe conhost.exe dllhost.exe installutil.exe msbuild.exe " +
    "regasm.exe regsvcs.exe forfiles.exe curl.exe tar.exe ntdsutil.exe").split(" "),
);

/** The campaign that ties this host to the most detections elsewhere. */
export function relatedCampaign(subject: Subject, campaigns: Campaign[]): RelatedCampaign | undefined {
  if (!subject.aid) return undefined;
  const best = campaigns
    .filter((c) => c.hosts.some((h) => h.aid === subject.aid))
    .sort((a, b) => b.severity_max - a.severity_max || b.detection_count - a.detection_count)[0];
  if (!best) return undefined;
  const file =
    best.type === "shared_binary"
      ? subject.detections.find((d) => d.sha256?.toLowerCase() === best.shared_artifact.toLowerCase())?.filename
      : best.type === "shared_command"
        ? best.shared_artifact.split("|")[0]
        : undefined;
  return {
    basis: CAMPAIGN_BASIS[best.type],
    label: best.artifact_label,
    ...(file && { file, builtIn: BUILT_IN.has(file.toLowerCase()) }),
    others: best.hosts.filter((h) => h.aid !== subject.aid).map((h) => ({ hostname: h.hostname, aid: h.aid })),
    detectionCount: best.detection_count,
    primer: reconstructPrimer(best),
  };
}
