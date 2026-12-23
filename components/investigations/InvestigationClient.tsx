"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, Circle, Loader2, MessageSquare, Minus, Quote, X } from "lucide-react";
import type { EvidenceItem, Finding, InvestigationDetail, PlanView, StepResult, Verdict } from "@/lib/investigations/types";
import { investigationContext } from "@/lib/ask";
import { useAskAbout } from "../ChatDock";
import HostLink from "../HostLink";
import SnackPanel from "../SnackPanel";
import { useToast } from "../ToastProvider";
import { useLetters } from "../useLetters";
import { IrChip, endpointIrEligibility } from "../irEligibility";
import { buildPrimerHref } from "../primerHandoff";
import { stillToDo } from "@/lib/investigations/todo";
import { Look } from "../Look";
import EvidenceBody from "./Evidence";
import Matching from "./Matching";
import { VERDICT_LABEL, VERDICT_MEANING, VerdictChip, ago, plural, postJson, primaryButton, quietButton, severityBar } from "./shared";

type Tab = "findings" | "detections" | "evidence" | "activity";
type Focus = { ref: string; quote?: string };

const EVIDENCE_NAME: Record<string, string> = {
  open_detections: "Open detections",
  falcon_triage_detection: "Detection triage",
  falcon_get_host_changes: "Recent changes on this host",
  extras_host_process_tree: "Process tree",
  falcon_search_detections: "Detection search",
  falcon_get_detection_details: "Detection details",
  falcon_search_hosts: "Host record",
  falcon_get_host_login_history: "Sign-in history",
  falcon_get_host_network_history: "Network address history",
  falcon_correlate_host_identity: "Identity activity on this host",
  falcon_idp_investigate_entity: "Identity profile",
  falcon_get_user_endpoint_history: "Hosts this person used",
  falcon_get_threatgraph_ran_on: "Where else it ran",
  falcon_search_indicators: "Threat intelligence",
  falcon_search_iocs: "Your custom indicators",
  falcon_search_actors: "Adversary lookup",
  falcon_search_vulnerabilities: "Vulnerabilities",
  falcon_search_ngsiem: "Event search",
  falcon_read_resource: "Reference",
};
const evidenceName = (tool: string) => EVIDENCE_NAME[tool] ?? "Lookup";

export default function InvestigationClient({ id, irEnabled }: { id: string; irEnabled: boolean }) {
  const [inv, setInv] = useState<InvestigationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setTab] = useState<Tab | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [meanings, setMeanings] = useState<Record<string, string>>({});
  const router = useRouter();
  useLetters((key) => {
    if (key !== "u") return false;
    router.push("/inbox");
    return true;
  });

  const load = useCallback(async () => {
    const r = await fetch(`/api/investigations/${encodeURIComponent(id)}`, { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { investigation?: InvestigationDetail; meanings?: Record<string, string>; error?: string };
    if (!r.ok || !j.investigation) throw new Error(j.error ?? "This investigation couldn't load.");
    setInv(j.investigation);
    setMeanings(j.meanings ?? {});
    setError(null);
  }, [id]);

  const safeLoad = useCallback(
    () => load().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))),
    [load],
  );
  useEffect(() => {
    void safeLoad();
  }, [safeLoad]);

  useAskAbout(inv && investigationContext(inv.id, inv.subject.title, inv.subject.aid, inv.subject.detections.map((d) => d.id)));

  const live = inv?.status === "running" || inv?.plan?.status === "executing";
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => void safeLoad(), 1500);
    return () => window.clearInterval(t);
  }, [live, safeLoad]);

  if (!inv) {
    return (
      <div className="mx-auto max-w-6xl">
        <BackLink />
        {error ? <p role="alert" className="mt-8 text-neutral-300">{error}</p> : <div className="mt-8 h-40 animate-pulse rounded-xl bg-neutral-900/60" />}
      </div>
    );
  }

  // A verdict given without an investigation has nothing found or gathered.
  const tabs: Array<[Tab, string, number | null]> = [
    ...(inv.manual ? [] : ([["findings", "Findings", inv.report?.findings.length ?? null]] as Array<[Tab, string, number | null]>)),
    ["detections", "Detections", inv.detectionCount],
    ...(inv.manual ? [] : ([["evidence", "Evidence", inv.evidence.length]] as Array<[Tab, string, number | null]>)),
    ["activity", "Activity", null],
  ];
  const tab = chosen ?? tabs[0][0];
  const shown = focus ? inv.evidence.find((e) => e.ref === focus.ref) : undefined;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <BackLink />
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">Couldn&apos;t refresh. {error}</p>}
      <Header inv={inv} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {inv.status === "running" && <Progress inv={inv} onChange={safeLoad} />}
          {(inv.status === "failed" || inv.status === "stopped") && (
            <div className="mb-6 rounded-xl border border-amber-800 bg-amber-950/30 px-5 py-4 text-sm text-amber-200">
              {inv.status === "stopped" ? "You stopped this investigation." : inv.error}
            </div>
          )}

          <div role="tablist" aria-label="Investigation details" className="flex gap-4 overflow-x-auto overflow-y-hidden border-b border-neutral-800 sm:gap-6">
            {tabs.map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                  tab === key ? "border-brand-500 text-neutral-50" : "border-transparent text-neutral-500 hover:text-neutral-200"
                }`}
              >
                {label}
                {n !== null && <span className="ml-1.5 text-neutral-500">{n}</span>}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="mt-6">
            {tab === "findings" && <Findings inv={inv} onOpen={setFocus} />}
            {tab === "detections" && <Detections inv={inv} meanings={meanings} />}
            {tab === "evidence" && <EvidenceList items={inv.evidence} onOpen={(ref) => setFocus({ ref })} />}
            {tab === "activity" && <Activity inv={inv} />}
          </div>
        </div>

        <aside aria-label="Decision and plan" className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:self-start">
          {inv.status === "ready" && <Decision key={inv.decidedAt ?? 0} inv={inv} onChange={safeLoad} />}
          {inv.recorded && inv.kind === "host" && (
            <section className={panel} aria-labelledby="matching-title">
              <h2 id="matching-title" className="mb-3 text-sm font-medium text-neutral-100">More of the same</h2>
              <Matching key={inv.recorded} id={inv.id} onDone={safeLoad} />
            </section>
          )}
          {inv.plan && <Plan key={inv.plan.id} inv={inv} plan={inv.plan} onChange={safeLoad} />}
          <StillToDo inv={inv} />
          <Next inv={inv} irEnabled={irEnabled} />
        </aside>
      </div>

      <DecideBar inv={inv} />

      <SnackPanel
        open={Boolean(shown)}
        onClose={() => setFocus(null)}
        title={shown ? evidenceName(shown.tool) : ""}
        subtitle={shown ? `${shown.ref} · ${new Date(shown.at).toLocaleString()}` : ""}
        width="lg"
      >
        {shown && <EvidenceBody key={`${shown.ref}:${focus?.quote ?? ""}`} item={shown} quote={focus?.quote} />}
      </SnackPanel>
    </div>
  );
}

/** On narrow screens the verdict and plan come after everything else, so this
 *  keeps the way to them in view. */
function DecideBar({ inv }: { inv: InvestigationDetail }) {
  const planned = inv.plan?.status === "proposed" && Date.now() <= inv.plan.expiresAt;
  if (inv.status !== "ready" || (inv.decision && !planned)) return null;
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-6 flex items-center justify-between gap-3 border-t border-neutral-800 bg-neutral-950/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
      <span className="min-w-0 truncate text-sm text-neutral-300">
        {inv.decision ? "Your plan is ready" : inv.report ? `Proposed: ${VERDICT_LABEL[inv.report.verdict].toLowerCase()}` : "Waiting for your verdict"}
      </span>
      <button type="button" className={primaryButton} onClick={() => go(inv.decision ? "plan" : "decide")}>
        {inv.decision ? "See the plan" : "Decide"}
      </button>
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/inbox" className="inline-flex items-center gap-1.5 text-sm text-neutral-500 transition-colors hover:text-neutral-200">
      <ArrowLeft className="h-4 w-4" /> Today
    </Link>
  );
}

function Header({ inv }: { inv: InvestigationDetail }) {
  const { subject, report, host } = inv;
  const meta = [
    `${subject.severityName} severity`,
    host?.role,
    host?.os ?? subject.platform,
    host?.status === "contained" || subject.contained ? "Contained" : null,
    `${inv.manual ? "Decided" : "Started"} ${ago(inv.createdAt)}`,
  ].filter(Boolean);
  return (
    <header className="mt-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full ${severityBar(subject.severity)}`} />
        <span className="text-[15px] font-medium text-neutral-200">
          {subject.kind === "host" ? <HostLink host={subject.hostname} aid={subject.aid} /> : subject.title}
        </span>
        <span className="text-sm text-neutral-500">{meta.join(" · ")}</span>
      </div>
      <h1 className="mt-3 max-w-4xl text-2xl font-semibold leading-snug tracking-tight text-white sm:text-3xl">
        {report?.headline ?? (inv.manual ? `Your verdict on ${subject.title}` : inv.status === "running" ? `Investigating ${subject.title}` : `Investigation of ${subject.title}`)}
      </h1>
      {report && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <VerdictChip verdict={report.verdict} />
            <span className="text-sm text-neutral-400">
              {report.downgradedFrom ? "No verdict proposed" : `Proposed with ${report.confidence} confidence`}
              {report.covers.length < subject.detections.length + subject.omitted &&
                `, covering ${report.covers.length} of ${plural(subject.detections.length + subject.omitted, "open detection")}`}
            </span>
          </div>
          {report.downgradedFrom && (
            <p className="mt-3 flex max-w-3xl gap-2 text-sm text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                The agent proposed {VERDICT_LABEL[report.downgradedFrom].toLowerCase()}. Eyas lowered it. {report.downgradeReason}
              </span>
            </p>
          )}
          {report.claimedHeadline && (
            <p className="mt-4 max-w-3xl text-sm text-neutral-500">The agent&apos;s unconfirmed account: {report.claimedHeadline}</p>
          )}
          <p className="mt-4 max-w-3xl whitespace-pre-line text-[15px] leading-relaxed text-neutral-300">{report.summary}</p>
        </>
      )}
      {inv.precedents.map((p) => (
        <p key={p.basis} className="mt-3 text-sm text-neutral-400">
          You&apos;ve decided {plural(p.total, "earlier investigation")} with {p.basis === "command" ? "the same command line" : "the same file and technique"}
          {": "}
          {[
            p.truePositive && `${p.truePositive} true positive`,
            p.falsePositive && `${p.falsePositive} false positive`,
            p.inconclusive && `${p.inconclusive} inconclusive`,
          ].filter(Boolean).join(", ")}
          {". "}
          <Link href={`/investigations/${p.latestId}`} className="text-neutral-200 underline decoration-neutral-600 underline-offset-4 hover:decoration-neutral-300">
            Latest: {p.latestTitle}
          </Link>
        </p>
      ))}
    </header>
  );
}

function Progress({ inv, onChange }: { inv: InvestigationDetail; onChange: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const last = inv.evidence.slice(-4).reverse();
  return (
    <div className="mb-6 rounded-xl border border-neutral-800 bg-neutral-900/40 px-5 py-4" aria-live="polite">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-[15px] text-neutral-100">
          <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
          {inv.phase}
        </div>
        <button
          type="button"
          className={quietButton}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            postJson(`/api/investigations/${inv.id}/stop`)
              .then(onChange)
              .catch((e: Error) => toast(e.message, { kind: "error" }))
              .finally(() => setBusy(false));
          }}
        >
          Stop
        </button>
      </div>
      <ul className="mt-3 space-y-1.5 text-sm text-neutral-400">
        {last.map((e) => (
          <li key={e.ref} className="flex items-center gap-2">
            {e.isError ? <X className="h-3.5 w-3.5 text-amber-400" /> : <Check className="h-3.5 w-3.5 text-teal-400" />}
            {evidenceName(e.tool)}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-neutral-500">You can leave this page. It keeps going, and it only reads.</p>
    </div>
  );
}

const WEIGHT: Record<Finding["weight"], string> = {
  supports: "Supports the verdict",
  contradicts: "Points the other way",
  context: "Context",
};

function ClaimEvidence({ f, label, inv, onOpen }: { f: Finding; label: string; inv: InvestigationDetail; onOpen: (f: Focus) => void }) {
  return (
    <>
      <p className="mt-1 text-xs text-neutral-500">
        {label}
        {f.status === "unsupported" && <span className="text-amber-300"> · No evidence behind this</span>}
        {f.status === "cited" && <span className="text-amber-300"> · Quote not found in the evidence</span>}
      </p>
      <div className="mt-2 space-y-1.5">
        {f.citations.filter((c) => c.status !== "missing").map((c, j) => {
          const ev = inv.evidence.find((e) => e.ref === c.ref);
          return (
            <button
              key={j}
              type="button"
              onClick={() => onOpen({ ref: c.ref, quote: c.status === "checked" ? c.quote : undefined })}
              className="group flex w-full items-start gap-2.5 rounded-lg border border-neutral-800 bg-neutral-900/40 px-3 py-2 text-left transition-colors hover:border-neutral-600"
            >
              {c.status === "checked" ? (
                <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-400" aria-label="Quote matched" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="Quote not found" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block break-words font-mono text-[13px] text-neutral-300">{c.quote || "No quote given"}</span>
                <span className="mt-0.5 block text-xs text-neutral-500 group-hover:text-neutral-300">
                  {ev ? evidenceName(ev.tool) : "Evidence"} · {c.ref}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Findings({ inv, onOpen }: { inv: InvestigationDetail; onOpen: (f: Focus) => void }) {
  const { report } = inv;
  if (!report) return <p className="text-sm text-neutral-500">Findings appear here when the investigation finishes.</p>;
  return (
    <div>
      <ol className="space-y-6">
        {report.findings.map((f, i) => (
          <li key={i} className="flex gap-4">
            <span
              className={`mt-2 h-2 w-2 shrink-0 rounded-full ${
                f.weight === "supports" ? "bg-neutral-200" : f.weight === "contradicts" ? "bg-amber-400" : "bg-neutral-600"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-relaxed text-neutral-100">{f.claim}</p>
              <ClaimEvidence f={f} label={WEIGHT[f.weight]} inv={inv} onOpen={onOpen} />
            </div>
          </li>
        ))}
      </ol>
      {report.openLeads && report.openLeads.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-medium text-neutral-200">Not explained yet</h2>
          <ul className="mt-4 space-y-6">
            {report.openLeads.map((f, i) => (
              <li key={i}>
                <p className="text-[15px] leading-relaxed text-neutral-100">{f.claim}</p>
                <ClaimEvidence f={f} label="Doesn't count toward the verdict" inv={inv} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.wouldChange.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-medium text-neutral-200">What would change this</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-neutral-300 marker:text-neutral-600">
            {report.wouldChange.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </section>
      )}
      <p className="mt-10 text-xs text-neutral-500">
        A matched quote means the text really is in what Falcon returned. It doesn&apos;t prove the conclusion drawn from it.
      </p>
    </div>
  );
}

function Detections({ inv, meanings }: { inv: InvestigationDetail; meanings: Record<string, string> }) {
  const covered = new Set(inv.report?.covers);
  return (
    <div className="space-y-3">
      {inv.subject.detections.map((d) => (
        <article key={d.id} className="rounded-xl border border-neutral-800 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className={`h-2 w-2 rounded-full ${severityBar(d.severity)}`} />
            <h3 className="text-[15px] font-medium text-neutral-100">{d.name}</h3>
            <span className="text-xs text-neutral-500">
              {[d.label, d.severityName, d.technique, ago(d.createdAt)].filter(Boolean).join(" · ")}
            </span>
            {inv.report && !covered.has(d.label) && <span className="text-xs text-amber-300">Not covered by the verdict</span>}
          </div>
          {meanings[d.name] && <p className="mt-1.5 text-sm text-neutral-400">{meanings[d.name]}</p>}
          {(d.cmdline ?? d.filepath ?? d.filename) && (
            <pre className="mt-2.5 whitespace-pre-wrap break-all font-mono text-[13px] text-neutral-400">{d.cmdline ?? d.filepath ?? d.filename}</pre>
          )}
          {(d.user || d.sha256 || d.host) && (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
              {d.user && <span>Account <Look kind="account" value={d.user} className="text-neutral-300" /></span>}
              {d.sha256 && <span>File <Look kind="file" value={d.sha256} label={d.filename ?? d.sha256.slice(0, 12)} className="text-neutral-300" /></span>}
              {d.host && <span>Host <Look kind="host" value={d.host} className="text-neutral-300" /></span>}
            </p>
          )}
          {d.disposition && <p className="mt-2 text-xs text-neutral-500">{d.disposition}</p>}
        </article>
      ))}
      {(inv.subject.repeats ?? 0) > 0 && (
        <p className="text-sm text-neutral-400">These stand for {plural(inv.subject.detections.length + inv.subject.repeats!, "detection")}. The other {inv.subject.repeats} {inv.subject.repeats === 1 ? "repeats" : "repeat"} the same activity.</p>
      )}
      {inv.subject.omitted > 0 && (
        <p className="text-sm text-amber-300">
          {plural(inv.subject.omitted, "more open detection")} here {inv.subject.omitted === 1 ? "wasn't" : "weren't"} {inv.manual ? "included" : "investigated"}.{" "}
          <Link href="/queue" className="underline underline-offset-4">See them in the queue</Link>
        </p>
      )}
    </div>
  );
}

function EvidenceList({ items, onOpen }: { items: EvidenceItem[]; onOpen: (ref: string) => void }) {
  if (items.length === 0) return <p className="text-sm text-neutral-500">Nothing gathered yet.</p>;
  return (
    <ul className="overflow-hidden rounded-xl border border-neutral-800 divide-y divide-neutral-800">
      {items.map((e) => (
        <li key={e.ref}>
          <button type="button" onClick={() => onOpen(e.ref)} className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-neutral-900/50">
            <span className="w-8 shrink-0 font-mono text-xs text-neutral-500">{e.ref}</span>
            <span className="min-w-0 flex-1 truncate text-[15px] text-neutral-200">{evidenceName(e.tool)}</span>
            {e.isError && <span className="text-xs text-amber-300">Failed</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function describeEvent(kind: string, d: Record<string, unknown>): string {
  const verdict = VERDICT_LABEL[d.verdict as Verdict] ?? "";
  switch (kind) {
    case "started":
      return `Investigation started on ${plural(Number(d.detections ?? 0), "detection")}`;
    case "report":
      return `Proposed ${verdict.toLowerCase()} with ${String(d.confidence)} confidence`;
    case "decided":
      return `You decided: ${verdict.toLowerCase()}${d.note ? `. “${String(d.note)}”` : ""}`;
    case "plan_approved":
      return `You approved: ${(d.steps as Array<{ title: string }> | undefined)?.map((s) => s.title).join(", ") ?? "the plan"}`;
    case "step":
      return String(d.detail ?? "");
    case "plan_interrupted":
      return "Eyas restarted while the plan was running. Check Falcon for what took effect.";
    case "plan_error":
      return `The plan stopped. ${String(d.error ?? "")}`;
    case "stopped":
      return "You stopped the investigation";
    case "failed":
      return `The investigation failed. ${String(d.error ?? "")}`;
    default:
      return kind;
  }
}

function Activity({ inv }: { inv: InvestigationDetail }) {
  return (
    <ol className="space-y-4 border-l border-neutral-800 pl-5">
      {inv.events.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[23.5px] top-2 h-1.5 w-1.5 rounded-full bg-neutral-500" />
          <p className="text-[15px] text-neutral-200">{describeEvent(e.kind, e.detail)}</p>
          <p className="text-xs text-neutral-500">{new Date(e.at).toLocaleString()}</p>
        </li>
      ))}
    </ol>
  );
}

const panel = "rounded-xl border border-neutral-800 bg-neutral-900/30 p-5";

function Decision({ inv, onChange }: { inv: InvestigationDetail; onChange: () => Promise<void> }) {
  const toast = useToast();
  const [choice, setChoice] = useState<Verdict | null>(inv.decision ?? null);
  const [note, setNote] = useState(inv.decisionNote ?? "");
  const [busy, setBusy] = useState(false);
  const changed = choice !== null && (choice !== inv.decision || note.trim() !== (inv.decisionNote ?? ""));
  const locked = inv.plan?.status === "executing";
  const save = useRef<HTMLButtonElement>(null);
  // A letter picks a verdict and moves to Save. It never saves by itself.
  useLetters((key) => {
    if (locked || (key !== "t" && key !== "f")) return false;
    setChoice(key === "t" ? "true_positive" : "false_positive");
    requestAnimationFrame(() => save.current?.focus());
    return true;
  });
  return (
    <section id="decide" className={`${panel} scroll-mt-20`} aria-labelledby="decision-title">
      <h2 id="decision-title" className="text-sm font-medium text-neutral-100">Your verdict</h2>
      <div role="radiogroup" aria-label="Verdict" className="mt-3 space-y-1.5">
        {(["true_positive", "false_positive", "inconclusive"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={choice === v}
            disabled={locked}
            onClick={() => setChoice(v)}
            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm transition-colors ${
              choice === v ? "border-neutral-400 bg-neutral-800/60 text-neutral-50" : "border-neutral-800 text-neutral-300 hover:border-neutral-600"
            }`}
          >
            {VERDICT_LABEL[v]}
            {inv.report?.verdict === v && !inv.report.downgradedFrom && <span className="text-xs text-neutral-500">Proposed</span>}
          </button>
        ))}
      </div>
      {choice && <p className="mt-2.5 text-xs leading-relaxed text-neutral-400">{VERDICT_MEANING[choice]}</p>}
      {choice && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          aria-label="Reason"
          placeholder="Reason (optional)"
          className="mt-3 w-full resize-y rounded-lg border border-neutral-800 bg-transparent px-3 py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-neutral-600"
        />
      )}
      {changed && (
        <button
          ref={save}
          type="button"
          className={`${quietButton} mt-3 w-full`}
          disabled={busy || locked}
          onClick={() => {
            setBusy(true);
            postJson(`/api/investigations/${inv.id}/decide`, { verdict: choice, note })
              .then(onChange)
              .catch((e: Error) => toast(e.message, { kind: "error" }))
              .finally(() => setBusy(false));
          }}
        >
          Save verdict
        </button>
      )}
      <p className="mt-3 text-xs text-neutral-500">Saved in Eyas only. Falcon changes when you approve the plan.</p>
    </section>
  );
}

const RESULT: Record<StepResult["status"], { label: string; tone: string }> = {
  confirmed: { label: "Confirmed", tone: "text-teal-300" },
  already_done: { label: "Already done", tone: "text-teal-300" },
  sent: { label: "Accepted", tone: "text-sky-300" },
  unknown: { label: "Unclear", tone: "text-amber-300" },
  failed: { label: "Failed", tone: "text-red-300" },
  not_run: { label: "Not run", tone: "text-neutral-500" },
};

function Plan({ inv, plan, onChange }: { inv: InvestigationDetail; plan: PlanView; onChange: () => Promise<void> }) {
  const toast = useToast();
  // Steps with a warning start unticked: someone has to choose them.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(plan.steps.filter((s) => !s.warning).map((s) => s.id)));
  const [busy, setBusy] = useState(false);
  const expired = plan.status === "proposed" && Date.now() > plan.expiresAt;
  const open = plan.status === "proposed" && !expired;
  const approved = plan.approvedStepIds ? new Set(plan.approvedStepIds) : picked;
  const title = open
    ? "Proposed plan"
    : expired
      ? "Plan expired"
      : { executing: "Running the plan", done: "Plan finished", failed: "Plan stopped", interrupted: "Plan interrupted", superseded: "", proposed: "" }[plan.status];
  return (
    <section id="plan" className={`${panel} scroll-mt-20`} aria-labelledby="plan-title">
      <h2 id="plan-title" className="flex items-center gap-2 text-sm font-medium text-neutral-100">
        {plan.status === "executing" && <Loader2 className="h-4 w-4 animate-spin text-brand-500" />}
        {title}
      </h2>
      <ol className="mt-4 space-y-5">
        {plan.steps.map((s) => {
          const result = plan.results.find((r) => r.stepId === s.id);
          const on = approved.has(s.id);
          return (
            <li key={s.id} className={on ? "" : "opacity-60"}>
              <label className="flex items-start gap-3">
                {open ? (
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (!n.delete(s.id)) n.add(s.id);
                        return n;
                      })
                    }
                    className="mt-1 h-4 w-4 accent-brand-600"
                  />
                ) : (
                  <StepIcon result={result} on={on} running={plan.status === "executing"} />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-neutral-100">{s.title}</span>
                  <span className="mt-1 block text-sm text-neutral-400">{s.why}</span>
                </span>
              </label>
              <div className="ml-7 mt-2 space-y-2 text-sm">
                {s.warning && (
                  <p className="flex gap-2 text-amber-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    {s.warning}
                  </p>
                )}
                {result ? (
                  <p>
                    <span className={RESULT[result.status].tone}>{RESULT[result.status].label}.</span>{" "}
                    <span className="text-neutral-400">{result.detail}</span>
                  </p>
                ) : (
                  <dl className="space-y-1.5 text-neutral-400">
                    <Fact term="Affects" text={s.kind === "resolve_detections" ? `${s.target}. ${s.impact}` : s.impact} />
                    <Fact term="To undo" text={s.undo} />
                    <Fact term="Checked by" text={s.check} />
                  </dl>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {open && (
        <>
          <button
            type="button"
            className={`${primaryButton} mt-5 w-full`}
            disabled={busy || picked.size === 0}
            onClick={() => {
              setBusy(true);
              postJson(`/api/investigations/${inv.id}/plan`, { plan_id: plan.id, hash: plan.hash, step_ids: [...picked] })
                .catch((e: Error) => toast(e.message, { kind: "error" }))
                .then(onChange)
                .finally(() => setBusy(false));
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Approve and run {plural(picked.size, "step")}
          </button>
          <p className="mt-2.5 text-xs text-neutral-500">Runs exactly these steps, once. It stops if one fails.</p>
        </>
      )}
      {expired && <p className="mt-4 text-sm text-neutral-400">Things may have changed since. Investigate again for a new plan.</p>}
      {plan.status === "interrupted" && <p className="mt-4 text-sm text-amber-300">Eyas restarted partway through. Check Falcon for what took effect.</p>}
    </section>
  );
}

/** The advice Eyas doesn't carry out, so it isn't mistaken for done. */
function StillToDo({ inv }: { inv: InvestigationDetail }) {
  const list = inv.status === "ready" ? stillToDo(inv) : [];
  if (list.length === 0) return null;
  const suggested = list.some((t) => t.suggested);
  return (
    <section className={panel} aria-labelledby="todo-title">
      <h2 id="todo-title" className="text-sm font-medium text-neutral-100">Still for you to do</h2>
      <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-neutral-300 marker:text-neutral-600">
        {list.map((t) => (
          <li key={t.text}>
            {t.text}
            {t.suggested && <span className="text-neutral-500"> *</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-neutral-500">
        Eyas doesn&apos;t do or track these.{suggested && " * Suggested by the investigation, so check it first."}
      </p>
    </section>
  );
}

function Fact({ term, text }: { term: string; text: string }) {
  return (
    <div>
      <dt className="inline text-neutral-500">{term}: </dt>
      <dd className="inline">{text}</dd>
    </div>
  );
}

function StepIcon({ result, on, running }: { result?: StepResult; on: boolean; running: boolean }) {
  const cls = "mt-1 h-4 w-4 shrink-0";
  if (!on) return <Minus className={`${cls} text-neutral-600`} />;
  if (!result) return running ? <Loader2 className={`${cls} animate-spin text-neutral-400`} /> : <Circle className={`${cls} text-neutral-600`} />;
  if (result.status === "failed" || result.status === "not_run") return <X className={`${cls} text-red-400`} />;
  if (result.status === "unknown") return <AlertTriangle className={`${cls} text-amber-400`} />;
  return <Check className={`${cls} text-teal-400`} />;
}

function Next({ inv, irEnabled }: { inv: InvestigationDetail; irEnabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (inv.status === "running") return null;
  const { subject } = inv;
  const where = subject.aid ? `host \`${subject.title}\` (AID \`${subject.aid}\`)` : `\`${subject.title}\``;
  const verdict = inv.decision ?? inv.report?.verdict;
  const follow = `Continue the investigation of ${where}.${verdict ? ` Verdict so far: ${VERDICT_LABEL[verdict].toLowerCase()}.` : ""} Detections: ${subject.detections.map((d) => d.id).join(", ")}.`;
  return (
    <div className="flex flex-col gap-2 [&>*]:justify-center">
      {subject.kind === "host" && (
        <IrChip
          size="md"
          label="Incident response"
          eligibility={endpointIrEligibility(
            {
              device_id: subject.aid,
              hostname: subject.hostname,
              platform_name: subject.platform,
              rtr_state: inv.host?.rtrState,
              product_type_desc: inv.host?.role,
            },
            irEnabled,
          )}
        />
      )}
      <button type="button" className={quietButton} onClick={() => router.push(buildPrimerHref(follow))}>
        <MessageSquare className="h-4 w-4" /> Continue in chat
      </button>
      <button
        type="button"
        className={quietButton}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          postJson<{ id: string }>("/api/investigations", { subject_key: subject.key })
            .then(({ id }) => router.push(`/investigations/${id}`))
            .catch((e: Error) => toast(e.message, { kind: "error" }))
            .finally(() => setBusy(false));
        }}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {inv.manual ? "Investigate" : "Investigate again"}
      </button>
    </div>
  );
}
