import { parseHostRef } from "./hosts/host-ref";

// What the Ask panel knows about the page behind it. Pure
// (scripts/test-ask.mjs). Only identifiers go to the agent, each checked for
// shape: detection names and command lines can carry an attacker's text, and
// the agent can look those up itself.

export type AskContext = {
  /** Changes when the thing on screen does. */
  key: string;
  /** "About <label>" */
  label: string;
  /** Said to the agent after the question. */
  note: string;
  questions: string[];
};

const DETECTION_ID = /^[A-Za-z0-9:_-]{8,200}$/;
const MAX_IDS = 25;
const INVESTIGATION_ID = /^inv_[0-9a-f]{16}$/;

const NOTE_OPEN = "\n\n[On screen in Eyas: ";

/** The question comes first, so it still reads as the question. */
export const withNote = (question: string, ctx: AskContext | null): string =>
  ctx ? `${question}${NOTE_OPEN}${ctx.note.replace(/[[\]\n]/g, " ")}. Use this only if the question is about it.]` : question;

/** What the person typed, for titles and for showing an old conversation. */
export const withoutNote = (text: string): string => {
  // A plain search, not a regex: this runs on whatever the person typed.
  const at = text.lastIndexOf(NOTE_OPEN);
  return at >= 0 && text.indexOf("]", at) === text.length - 1 ? text.slice(0, at) : text;
};

export function hostContext(h: { hostname?: string; aid?: string; detectionIds?: string[] }): AskContext | null {
  const name = parseHostRef(h.hostname);
  const aid = h.aid ? parseHostRef(h.aid) : null;
  const hostname = name && "hostname" in name ? name.hostname : null;
  const id = aid && "aid" in aid ? aid.aid : null;
  if (!hostname && !id) return null;
  const ids = (h.detectionIds ?? []).filter((d) => DETECTION_ID.test(d)).slice(0, MAX_IDS);
  return {
    key: `host:${id ?? hostname}`,
    label: hostname ?? "this host",
    note: `host \`${hostname ?? id}\`${id ? ` (AID \`${id}\`)` : ""}${ids.length ? `, open detections ${ids.join(", ")}` : ""}`,
    questions: ids.length
      ? ["What happened on this host?", "Is this likely a real threat?", "What should I do first?"]
      : ["Has anything happened on this host lately?", "What should be patched here first?", "Who has been signing in to it?"],
  };
}

export function detectionsContext(key: string, label: string, detectionIds: string[]): AskContext | null {
  const ids = detectionIds.filter((d) => DETECTION_ID.test(d)).slice(0, MAX_IDS);
  if (ids.length === 0) return null;
  return {
    key,
    label,
    note: `open detections ${ids.join(", ")}`,
    questions: ["What happened here?", "Is this likely a real threat?", "What should I do first?"],
  };
}

/** Questions worth asking from each page. Longest address first. */
const PAGES: Array<[path: string, label: string, questions: string[]]> = [
  ["/inbox", "today's detections", ["What should I look at first?", "Are any of these related?"]],
  ["/queue", "open detections", ["What should I look at first?", "Which of these look like false positives?"]],
  ["/hosts", "your hosts", ["Which hosts are most at risk right now?", "Which hosts haven't checked in lately?"]],
  ["/cases", "your cases", ["Which open cases need attention?", "Which cases have no owner?"]],
  ["/quarantine", "quarantined files", ["Which held files are most likely harmless?", "What was quarantined most recently?"]],
  ["/vulnerabilities", "your vulnerabilities", ["What should I patch first?", "Which of these are being exploited?"]],
  ["/intel", "adversaries", ["Which adversaries are most relevant to us?", "What do they usually target?"]],
  ["/recon", "leaked data", ["Are any of our accounts in recent leaks?"]],
  ["/shadow-ai", "AI use", ["Which unapproved AI tools are in use?", "Which hosts run them?"]],
  ["/prevention", "prevention policies", ["Which policies only detect and don't block?", "What should I turn on first?"]],
  ["/identity", "identity risk", ["Which accounts are riskiest?", "Were there unusual sign-ins this week?"]],
  ["/discover", "your assets", ["Which devices have no sensor?", "Who has admin rights they may not need?"]],
  ["/data-protection", "data protection", ["What has data protection caught lately?"]],
  ["/correlation", "correlation rules", ["Which rules are stale?", "What are we missing?"]],
  ["/workflows", "workflows", ["Which workflows are failing, and why?"]],
];

export function pageContext(pathname: string): AskContext | null {
  const hit = PAGES.find(([p]) => pathname === p || pathname.startsWith(`${p}/`));
  if (!hit) return null;
  const [path, label, questions] = hit;
  return { key: `page:${path}`, label, note: `the page about ${label}`, questions };
}

export function investigationContext(id: string, title: string, aid: string | undefined, detectionIds: string[]): AskContext | null {
  if (!INVESTIGATION_ID.test(id)) return null;
  const base = (aid && hostContext({ hostname: title, aid, detectionIds })) || detectionsContext(id, title, detectionIds);
  return base && { ...base, key: id };
}
