"use client";

import Link from "next/link";
import { ChartNoAxesColumn, Link2, Loader2 } from "lucide-react";
import type { InboxItem, QuickVerdict, SubjectDetection } from "@/lib/investigations/types";
import { stillToCleanUp } from "@/lib/investigations/todo";
import { needsCleanUp } from "@/lib/investigations/today";
import { IrChip, endpointIrEligibility, identityIrEligibility } from "../irEligibility";
import { buildPrimerHref } from "../primerHandoff";
import HostLink from "../HostLink";
import { Look } from "../Look";
import { useSpread } from "../spreadContext";
import QuickDecision, { type Asking } from "./QuickDecision";
import { VerdictChip, ago, when, isRunning, plural, primaryButton, quietButton, severityBar } from "./shared";

/** Says which program it is, because two hosts running PowerShell isn't news. */
const relatedLead = ({ basis, file }: NonNullable<InboxItem["related"]>) =>
  basis === "user"
    ? "The same account shows up on"
    : basis === "file"
      ? `The same file${file ? `, ${file},` : ""} set off detections on`
      : `The same technique${file ? ` with ${file}` : ""} set off detections on`;

/** Decided in Falcon, with others still open that may be the same thing. */
export const canMatch = (i: InboxItem) => i.open && i.subject.kind === "host" && Boolean(i.investigation?.recorded) && (i.newSince > 0 || i.leftover);

type Group = { name: string; count: number; severity: number; technique?: string };

function groupByName(detections: SubjectDetection[]): Group[] {
  const by = new Map<string, Group>();
  for (const d of detections) {
    const g = by.get(d.name) ?? { name: d.name, count: 0, severity: 0, technique: d.technique ?? d.tactic };
    g.count += 1;
    g.severity = Math.max(g.severity, d.severity);
    by.set(d.name, g);
  }
  return [...by.values()].sort((a, b) => b.severity - a.severity || b.count - a.count);
}

/** What a row on Today is about, and what can be done with it. */
export default function TodayDetail({
  item,
  meanings,
  irEnabled,
  busy,
  onStart,
  canDecide,
  canWait,
  applying,
  asking,
  onAsk,
  onVerdict,
  onLater,
  onBringBack,
  onMatching,
  onTimeline,
}: {
  item: InboxItem;
  meanings?: Record<string, string>;
  irEnabled: boolean;
  busy: boolean;
  onStart: () => void;
  canDecide: boolean;
  canWait: boolean;
  /** A verdict is on its way to Falcon. */
  applying: boolean;
  asking: Asking | null;
  onAsk: (what: Asking | null) => void;
  onVerdict: (verdict: QuickVerdict, title: string) => void;
  onLater: (until: number, label: string) => void;
  onBringBack: () => void;
  /** Look for more of what was already decided. */
  onMatching: () => void;
  /** Decide some of them by time or kind. Absent when that isn't possible. */
  onTimeline?: () => void;
}) {
  const spread = useSpread();
  const { subject, investigation: inv, newSince, leftover, related, snoozedUntil, open } = item;
  const groups = groupByName(subject.detections);
  const count = subject.detections.length + subject.omitted;
  const users = [...new Set(subject.detections.map((d) => d.user).filter((u): u is string => Boolean(u)))];
  const worst = subject.detections.filter((d) => d.cmdline).sort((a, b) => b.severity - a.severity)[0];
  const hosts = subject.kind === "host" ? [] : [...new Set(subject.detections.map((d) => d.host).filter((h): h is string => Boolean(h)))];
  const usable = inv && (inv.status === "ready" || isRunning(inv));
  const canStart = open && !applying && (!usable || newSince > 0 || leftover || inv.manual);
  const ir =
    subject.kind === "host"
      ? endpointIrEligibility({ device_id: subject.aid, hostname: subject.hostname, platform_name: subject.platform }, irEnabled)
      : subject.kind === "identity"
        ? identityIrEligibility(subject.user?.split("\\").pop(), irEnabled)
        : null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="break-words text-xl font-semibold tracking-tight text-white">
          {subject.kind === "host" ? <HostLink host={subject.hostname} aid={subject.aid} /> : subject.title}
        </h2>
        <p className="mt-1 text-sm text-neutral-400">
          {subject.severityName} · {plural(count, "detection")}
          {subject.newestAt ? ` · latest ${ago(subject.newestAt)}` : ""}
          {subject.platform ? ` · ${subject.platform}` : ""}
          {subject.contained && <span className="text-teal-300"> · Isolated from the network</span>}
        </p>
      </div>

      {usable && (
        <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3.5">
          {isRunning(inv) ? (
            <p className="flex items-center gap-2 text-sm text-neutral-200">
              <Loader2 className="h-4 w-4 animate-spin text-neutral-400" />
              {inv.phase}…
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {inv.decision ? (
                  <VerdictChip verdict={inv.decision} />
                ) : (
                  inv.verdict && <VerdictChip verdict={inv.verdict} prefix={inv.verdict === "inconclusive" ? undefined : "Likely"} />
                )}
                <span className="text-xs text-neutral-500">{inv.decision ? "Your decision" : "Proposed, waiting for you"}</span>
              </div>
              {inv.headline && <p className="mt-2 text-[15px] leading-snug text-neutral-100">{inv.headline}</p>}
            </>
          )}
          {applying && (
            <p className="mt-2 flex items-center gap-2 text-sm text-neutral-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-400" />
              Updating Falcon…
            </p>
          )}
          {inv.planProblem && <p className="mt-2 text-sm text-amber-300">Falcon wasn&apos;t updated. {inv.planProblem}</p>}
          {newSince > 0 && <p className="mt-2 text-xs text-amber-300">{plural(newSince, "detection")} arrived after this.</p>}
          {newSince === 0 && leftover && inv.decision && <p className="mt-2 text-xs text-amber-300">Other detections here still need a verdict.</p>}
          {canMatch(item) && (
            <button type="button" className={`${quietButton} mt-3`} onClick={onMatching}>
              Find more of the same
            </button>
          )}
        </div>
      )}
      {open && ((subject.confirmed ?? 0) > 0 || needsCleanUp(item)) && !applying && <CleanUp item={item} />}
      {inv?.status === "failed" && <p className="text-sm text-amber-300">The last investigation didn&apos;t finish.</p>}

      {snoozedUntil && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
          Back {when(snoozedUntil)}
          <button type="button" onClick={onBringBack} className="text-neutral-200 underline underline-offset-4 hover:text-white">
            Bring back now
          </button>
        </p>
      )}

      <div className={asking ? "hidden" : "space-y-2"}>
        <div className="flex flex-wrap items-center gap-2">
          {usable && (
            <Link data-act="" href={`/investigations/${inv.id}`} className={inv.manual ? quietButton : primaryButton}>
              {inv.manual ? "See the record" : inv.status === "ready" && !inv.decision ? "Review and decide" : "Open investigation"}
            </Link>
          )}
          {usable && inv.reportId && (
            <Link href={`/investigations/${inv.reportId}`} className={quietButton}>
              Last investigation
            </Link>
          )}
          {canStart && (
            <button type="button" data-act="" data-start="" className={usable && !inv.manual ? quietButton : primaryButton} disabled={busy} onClick={onStart}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {inv && !inv.manual ? "Investigate again" : "Investigate"}
            </button>
          )}
          {ir && <IrChip eligibility={ir} label={subject.kind === "identity" ? "Identity IR" : "IR"} />}
        </div>
        {(canStart || ir?.state === "eligible") && (
          <p className="text-xs text-neutral-500">
            {[
              canStart && "Investigate only reads. It takes a few minutes and uses Claude credit.",
              ir?.state === "eligible" && "IR opens in chat, and asks you before each change.",
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
      </div>

      {asking ? (
        <QuickDecision subjectKey={subject.key} asking={asking} onVerdict={onVerdict} onLater={onLater} onCancel={() => onAsk(null)} />
      ) : (
        (canDecide || (canWait && !snoozedUntil)) && (
          <div className="flex flex-wrap items-center gap-2">
            {canDecide && (
              <>
                <button type="button" data-act="" aria-keyshortcuts="F" className={quietButton} onClick={() => onAsk("false_positive")}>
                  False positive
                </button>
                <button type="button" aria-keyshortcuts="T" className={quietButton} onClick={() => onAsk("true_positive")}>
                  True positive
                </button>
              </>
            )}
            {canWait && !snoozedUntil && (
              <button type="button" aria-keyshortcuts="R" className={quietButton} onClick={() => onAsk("later")}>
                Remind me
              </button>
            )}
          </div>
        )
      )}
      {onTimeline && !asking && (
        <button type="button" onClick={onTimeline} className="flex items-center gap-1.5 text-sm text-neutral-300 underline decoration-neutral-600 underline-offset-4 hover:text-white">
          <ChartNoAxesColumn className="h-4 w-4" /> Decide only some, by time or kind
        </button>
      )}

      {related && (
        <div className="rounded-lg border border-orange-900/70 bg-orange-950/20 p-3.5 text-sm">
          <p className="flex gap-2 text-neutral-200">
            <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
            <span>
              {relatedLead(related)}{" "}
              <span className="font-medium text-neutral-50">
                {related.others.slice(0, 3).map((h, i) => (
                  <span key={h.aid ?? h.hostname}>
                    {i > 0 && ", "}
                    <Look kind="host" value={h.aid ?? h.hostname} label={h.hostname} />
                  </span>
                ))}
                {related.others.length > 3 ? ` and ${related.others.length - 3} more` : ""}
              </span>
              .
              {related.builtIn && <span className="text-neutral-400"> It comes with Windows, so that alone doesn&apos;t link them.</span>}
            </span>
          </p>
          <p className="ml-6 mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-neutral-300">
            {related.spread && (
              <button type="button" onClick={() => spread.show({ anchor: related.spread!, label: related.file ?? related.label, primer: related.primer })} className="underline underline-offset-4 hover:text-white">
                See how far it spread
              </button>
            )}
            <Link href={buildPrimerHref(related.primer)} className="underline underline-offset-4 hover:text-white">
              Trace it with Claude
            </Link>
          </p>
        </div>
      )}

      <Block title="What was detected">
        <ul className="space-y-2.5">
          {groups.slice(0, 6).map((g) => (
            <li key={g.name} className="flex gap-2.5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${severityBar(g.severity)}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-neutral-100">
                  {g.name}
                  {g.count > 1 && <span className="ml-1.5 text-neutral-500">×{g.count}</span>}
                </span>
                {meanings?.[g.name] ? (
                  <span className="mt-0.5 block text-[13px] leading-snug text-neutral-400">{meanings[g.name]}</span>
                ) : (
                  g.technique && <span className="block text-xs text-neutral-500">{g.technique}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
        {(groups.length > 6 || subject.omitted > 0) && (
          <p className="mt-2.5 text-xs text-neutral-500">
            {[
              groups.length > 6 && `${plural(groups.length - 6, "more kind")}`,
              subject.omitted > 0 && `${plural(subject.omitted, "older or lower-ranked detection")} not listed`,
            ]
              .filter(Boolean)
              .join(", ")}
            . <Link href="/queue" className="underline underline-offset-4 hover:text-neutral-200">See all detections</Link>
          </p>
        )}
      </Block>

      {users.length > 0 && subject.kind === "host" && (
        <Block title={users.length === 1 ? "Account involved" : "Accounts involved"}>
          <p className="break-words text-neutral-200">
            {users.slice(0, 5).map((u, i) => (
              <span key={u}>
                {i > 0 && ", "}
                <Look kind="account" value={u} />
              </span>
            ))}
            {users.length > 5 && ` and ${users.length - 5} more`}
          </p>
        </Block>
      )}

      {hosts.length > 0 && (
        <Block title={hosts.length === 1 ? "Host involved" : "Hosts involved"}>
          <p className="break-words text-neutral-200">
            {hosts.slice(0, 5).map((h, i) => (
              <span key={h}>
                {i > 0 && ", "}
                <Look kind="host" value={h} />
              </span>
            ))}
            {hosts.length > 5 && ` and ${hosts.length - 5} more`}
          </p>
        </Block>
      )}

      {worst && (
        <Block title="Command behind the most severe one">
          <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-neutral-950 p-3 font-mono text-xs leading-relaxed text-neutral-300">
            {worst.cmdline}
          </pre>
          {worst.sha256 && (
            <p className="mt-2 text-[13px] text-neutral-500">
              Run by <Look kind="file" value={worst.sha256} label={worst.filename ?? "this file"} className="text-neutral-200" />
            </p>
          )}
        </Block>
      )}

      {subject.reasons.length > 0 && (
        <Block title="Why it's ranked here">
          <p className="text-neutral-300">{subject.reasons.join(", ")}</p>
        </Block>
      )}
    </div>
  );
}

/** A verdict doesn't fix anything, so this says what would. */
function CleanUp({ item }: { item: InboxItem }) {
  const list = stillToCleanUp(item);
  const suggested = list.some((t) => t.suggested);
  const n = item.subject.confirmed ?? 0;
  const names = [...new Set(item.subject.threats?.map((t) => t.name))];
  return (
    <section className="rounded-lg border border-red-900/60 bg-red-950/20 p-3.5 text-sm" aria-labelledby="cleanup-title">
      <h3 id="cleanup-title" className="font-medium text-neutral-50">
        {n > 0 ? `${plural(n, "confirmed detection")} still open` : "Confirmed here, but Falcon doesn't have the verdict"}
      </h3>
      {names.length > 0 && <p className="mt-0.5 text-neutral-400">{names.slice(0, 3).join(", ")}{names.length > 3 && ` and ${names.length - 3} more`}</p>}
      <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-neutral-300 marker:text-neutral-600">
        {list.map((t) => (
          <li key={t.text}>
            {t.text}
            {t.suggested && <span className="text-neutral-500"> *</span>}
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs text-neutral-500">
        Eyas doesn&apos;t do or track these.{suggested && " * Suggested by the investigation, so check it first."}
      </p>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-neutral-800 pt-4 text-sm">
      <h3 className="mb-2 text-[13px] text-neutral-500">{title}</h3>
      {children}
    </div>
  );
}
