import type {
  ActionKind,
  Citation,
  Confidence,
  EvidenceItem,
  Finding,
  Report,
  Subject,
  Verdict,
} from "./types";

// Parse the agent's report and check it against the evidence Eyas recorded.
// The agent's word is never enough: a finding counts only when the text it
// quotes is in the stored tool result. Pure (scripts/test-investigations.mjs).

const VERDICTS: readonly Verdict[] = ["true_positive", "false_positive", "inconclusive"];
const CONFIDENCES: readonly Confidence[] = ["high", "medium", "low"];
const WEIGHTS = ["supports", "contradicts", "context"] as const;
const ACTIONS: readonly ActionKind[] = ["contain_host", "resolve_detections"];
const MIN_QUOTE = 6;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Plain words for a failed run. Model errors carry an HTTP status and a raw
 *  JSON body the operator can't act on. */
export function describeRunError(e: unknown): string {
  const status = isObj(e) ? e.status : undefined;
  if (status === 401 || status === 403) return "Anthropic rejected the saved credentials. Update them in Config, then investigate again.";
  if (status === 429) return "Anthropic's rate or spending limit was reached. Try again later.";
  if (typeof status === "number" && status >= 500) return "Anthropic is having trouble right now. Try again in a few minutes.";
  return e instanceof Error ? e.message : String(e);
}

/** The last complete JSON object in the text that has a verdict. */
export function extractJson(raw: string): Obj | null {
  let found: Obj | null = null;
  for (let i = raw.indexOf("{"); i !== -1; i = raw.indexOf("{", i + 1)) {
    let depth = 0;
    let inString = false;
    let end = -1;
    for (let j = i; j < raw.length; j++) {
      const c = raw[j];
      if (inString) {
        if (c === "\\") j++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        end = j;
        break;
      }
    }
    if (end === -1) continue;
    try {
      const v: unknown = JSON.parse(raw.slice(i, end + 1));
      if (isObj(v) && "verdict" in v) {
        found = v;
        i = end;
      }
    } catch {
      // not JSON from here; try the next brace
    }
  }
  return found;
}

/** Tool results are JSON text, so backslashes and quotes arrive escaped while
 *  the agent usually quotes the plain value. Compare both in one form. */
export function normalizeForMatch(s: string): string {
  return s
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\+/g, "\\")
    .replace(/\\"/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export type ParseResult = { ok: true; report: Report } | { ok: false; error: string };

/** Cut at a word, so a long headline never stops mid-word. */
function shorten(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.]+$/, "")}…`;
}

function claims(v: unknown, max: number): Finding[] {
  return list(v)
    .filter(isObj)
    .slice(0, max)
    .map((f) => ({
      claim: text(f.claim, 600),
      weight: WEIGHTS.includes(f.weight as (typeof WEIGHTS)[number]) ? (f.weight as Finding["weight"]) : "context",
      status: "unsupported" as const,
      citations: list(f.evidence)
        .filter(isObj)
        .slice(0, 5)
        .map((c): Citation => ({
          ref: text(c.ref, 8).toUpperCase(),
          quote: text(c.quote, 400),
          status: "missing",
        })),
    }))
    .filter((f) => f.claim);
}

export function parseReport(raw: string, subject: Subject): ParseResult {
  const o = extractJson(raw);
  if (!o) return { ok: false, error: "No JSON object with a verdict was found." };
  if (!VERDICTS.includes(o.verdict as Verdict)) {
    return { ok: false, error: `verdict must be one of ${VERDICTS.join(", ")}.` };
  }
  const headline = shorten(text(o.headline, 1000), 240);
  const summary = text(o.summary, 3000);
  if (!headline || !summary) return { ok: false, error: "headline and summary are required." };
  const findings = claims(o.findings, 12);
  if (findings.length === 0) return { ok: false, error: "At least one finding with a claim is required." };

  const known = new Set(subject.detections.map((d) => d.label));
  const covers = [...new Set(list(o.covers).map((c) => text(c, 8).toUpperCase()))].filter((c) => known.has(c));

  const actions: Report["actions"] = [];
  for (const a of list(o.actions).filter(isObj)) {
    const kind = a.kind as ActionKind;
    if (ACTIONS.includes(kind) && !actions.some((x) => x.kind === kind)) {
      actions.push({ kind, why: text(a.why, 400) || "No reason given." });
    }
  }

  return {
    ok: true,
    report: {
      headline,
      summary,
      verdict: o.verdict as Verdict,
      confidence: CONFIDENCES.includes(o.confidence as Confidence) ? (o.confidence as Confidence) : "low",
      findings,
      openLeads: claims(o.open_leads, 6).map((f) => ({ ...f, weight: "context" })),
      wouldChange: list(o.would_change).map((w) => text(w, 300)).filter(Boolean).slice(0, 6),
      covers,
      actions,
      followUps: list(o.follow_up).map((w) => text(w, 300)).filter(Boolean).slice(0, 6),
    },
  };
}

// These return the detection's own record again, so their text can be E1 in
// another wrapper.
const DETECTION_RECORD_TOOLS = new Set([
  "falcon_triage_detection",
  "falcon_get_detection_details",
  "falcon_search_detections",
]);
// What a triage result adds beyond the detection, what people wrote on it and
// Falcon's own opinion of it.
const TRIAGE_FACTS = ["host", "user", "process", "file", "related"];

/** The part of a result that can count as more than the detection itself. */
function independentBody(e: EvidenceItem): string {
  if (e.tool !== "falcon_triage_detection") return normalizeForMatch(e.output);
  try {
    const o = JSON.parse(e.output) as Obj;
    return normalizeForMatch(JSON.stringify(TRIAGE_FACTS.map((k) => o[k])));
  } catch {
    return ""; // cut short: can't tell the sections apart
  }
}

const RANK = { checked: 2, cited: 1, missing: 0 } as const;

/** Set every citation's status from the stored evidence, then lower a verdict
 *  the evidence doesn't carry. The detections themselves are always E1. */
export function groundReport(report: Report, evidence: EvidenceItem[]): Report {
  const byRef = new Map(evidence.map((e) => [e.ref, { isError: e.isError, body: normalizeForMatch(e.output) }]));
  const checkQuotes = (f: Finding): Finding => {
    const citations = f.citations.map((c): Citation => {
      const e = byRef.get(c.ref);
      if (!e || e.isError) return { ...c, status: "missing" };
      const q = normalizeForMatch(c.quote);
      return { ...c, status: q.length >= MIN_QUOTE && e.body.includes(q) ? "checked" : "cited" };
    });
    const best = Math.max(0, ...citations.map((c) => RANK[c.status]));
    return { ...f, citations, status: best === 2 ? "checked" : best === 1 ? "cited" : "unsupported" };
  };
  const findings = report.findings.map(checkQuotes);
  const openLeads = report.openLeads?.map(checkQuotes);

  const e1Body = byRef.get("E1")?.body ?? "";
  const beyondDetection = (c: Citation): boolean => {
    if (c.status !== "checked" || c.ref === "E1") return false;
    const e = evidence.find((x) => x.ref === c.ref);
    if (!e || !DETECTION_RECORD_TOOLS.has(e.tool)) return !!e;
    const q = normalizeForMatch(c.quote);
    return !e1Body.includes(q) && independentBody(e).includes(q);
  };

  const checkedSupport = findings.filter((f) => f.weight === "supports" && f.status === "checked");
  let reason: string | undefined;
  if (report.verdict !== "inconclusive") {
    if (checkedSupport.length === 0) {
      reason = "No supporting finding could be matched to what the tools returned.";
    } else if (
      report.verdict === "false_positive" &&
      // Closing a detection needs something beyond the detection's own text.
      !checkedSupport.some((f) => f.citations.some(beyondDetection))
    ) {
      reason = "The only matching evidence is the detection itself, which isn't enough to dismiss it.";
    } else if (report.covers.length === 0) {
      reason = "The report didn't say which detections its verdict covers.";
    }
  }
  if (!reason) return { ...report, findings, openLeads };
  return {
    ...report,
    findings,
    openLeads,
    // Don't lead with a conclusion the evidence doesn't carry.
    headline: "The evidence doesn't settle this yet.",
    claimedHeadline: report.headline,
    verdict: "inconclusive",
    confidence: "low",
    actions: [],
    downgradedFrom: report.verdict,
    downgradeReason: reason,
  };
}
