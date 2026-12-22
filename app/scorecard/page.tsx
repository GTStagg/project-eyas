import { EmptyRow, Section, StatTile } from "@/components/ui";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { getActiveEnvironment, getActiveEnvironmentId } from "@/lib/config/environments";
import { computeScorecard } from "@/lib/scorecard/compute";
import type { ActivityMetrics, OperationsMetrics, PostureDigest, PostureHeadline } from "@/lib/scorecard/types";

export const dynamic = "force-dynamic";

const WINDOW_DAYS = 30;

// Plain-language names for the raw agent-activity surfaces. The investigate:*
// sub-surfaces all roll up to "Host investigation" at render so the list reads
// in operator terms, not internal slugs.
const SURFACE_LABEL: Record<string, string> = {
  chat: "Chat",
  briefing: "Daily briefing",
  investigate: "Host investigation",
  "investigate:fingerprint": "Host investigation",
  "investigate:threats": "Host investigation",
  "investigate:posture": "Host investigation",
  ngsiem: "Threat hunting",
  "ngsiem-playbook": "Threat hunting",
  "triage-vulns": "Vulnerability triage",
  "triage-detections": "Detection triage",
  "queue-brief": "Queue review",
  lookup: "Artifact lookup",
  intel: "Adversary intel",
  "patch-plan": "Patch planning",
  "adversary-exposure": "Adversary exposure",
  recon: "Exposure recon",
  "host-groups": "Host groups",
  malquery: "Malware search",
  workflows: "Workflow review",
  identity: "Identity posture",
  "threat-graph": "Threat graph",
  quarantine: "Quarantine review",
  correlation: "Correlation rules",
  "data-protection": "Data protection",
  discover: "Asset discovery",
  "incident-report": "Incident report",
};

function humanizeSurface(slug: string): string {
  const known = SURFACE_LABEL[slug];
  if (known) return known;
  const base = slug.split(":")[0].replace(/[-_]/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function fmtInt(n: number): string {
  return n.toLocaleString("en-US");
}

function fmtDuration(ms: number | null): string {
  if (ms === null) return "—";
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function signed(n: number): string {
  if (n > 0) return `+${fmtInt(n)}`;
  if (n < 0) return `−${fmtInt(Math.abs(n))}`;
  return "0";
}

export default async function ScorecardPage() {
  const envId = getActiveEnvironmentId();
  const scorecard = await computeScorecard(envId, { windowDays: WINDOW_DAYS });
  const { operations, activity, posture } = scorecard;

  return (
    <AppShell title="Scorecard">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-8">
          <PageHero eyebrow="Scorecard" title={`What was done from here in the last ${scorecard.windowDays} days, and how your posture moved.`} />

          <OperationsSection ops={operations} />
          <ActivitySection activity={activity} />
          <PostureSection posture={posture} />
        </div>
      </main>
    </AppShell>
  );
}

// Neutral period-over-period note for activity counts (more or less work is not
// inherently good or bad — unlike posture, which is colored by direction).
function PriorDelta({ current, prev, unit }: { current: number; prev: number; unit: string }) {
  const delta = current - prev;
  if (prev === 0 && current === 0) return <span>No {unit} before</span>;
  return (
    <span>
      {signed(delta)} on the {WINDOW_DAYS} days before
    </span>
  );
}

function OperationsSection({ ops }: { ops: OperationsMetrics }) {
  if (ops.engagements === 0) {
    return (
      <Section title="Incident response">
        <EmptyRow>No incident responses yet. Start one from any host with the IR button.</EmptyRow>
      </Section>
    );
  }

  return (
    <Section title="Incident response">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Hosts responded to"
          value={fmtInt(ops.engagements)}
          sub={<PriorDelta current={ops.engagements} prev={ops.engagementsPrev} unit="responses" />}
        />
        <StatTile
          label="Median time to close"
          value={fmtDuration(ops.medianCloseMs)}
          sub={ops.meanCloseMs !== null ? `mean ${fmtDuration(ops.meanCloseMs)}` : undefined}
        />
        <StatTile
          label="Detections resolved"
          value={fmtInt(ops.detectionsResolved)}
          sub={
            <PriorDelta
              current={ops.detectionsResolved}
              prev={ops.detectionsResolvedPrev}
              unit="detections"
            />
          }
        />
        <StatTile
          label="Actions reviewed"
          value={fmtInt(ops.actions.reviewed)}
          sub={`${ops.actions.allowed} allowed · ${ops.actions.declined} declined · ${ops.actions.expired} expired`}
        />
      </div>
      <div className="mt-3 text-[13px] text-neutral-500">
        {fmtInt(ops.turns)} {ops.turns === 1 ? "turn" : "turns"} ·{" "}
        {fmtInt(ops.iterations)} {ops.iterations === 1 ? "step" : "steps"}
        {ops.erroredEngagements > 0
          ? ` · ${fmtInt(ops.erroredEngagements)} with errors`
          : ""}
      </div>
    </Section>
  );
}

function ActivitySection({ activity }: { activity: ActivityMetrics }) {
  // Merge sub-surfaces that share a plain-language label (e.g. the investigate:*
  // family) so the list reads cleanly and counts aren't split across slugs.
  const merged = new Map<string, number>();
  for (const s of activity.bySurface) {
    const label = humanizeSurface(s.surface);
    merged.set(label, (merged.get(label) ?? 0) + s.runs);
  }
  const surfaces = [...merged.entries()]
    .map(([label, runs]) => ({ label, runs }))
    .sort((a, b) => b.runs - a.runs);
  const max = surfaces.reduce((m, s) => Math.max(m, s.runs), 0);

  if (activity.totalRuns === 0) {
    return (
      <Section title="Work done with Claude">
        <EmptyRow>No chats or reports yet.</EmptyRow>
      </Section>
    );
  }

  return (
    <Section title="Work done with Claude">
      <div className="grid gap-3 lg:grid-cols-3">
        <StatTile
          label="Chats and reports"
          value={fmtInt(activity.totalRuns)}
          sub={<PriorDelta current={activity.totalRuns} prev={activity.totalRunsPrev} unit="runs" />}
        />
        <StatTile label="Steps taken" value={fmtInt(activity.iterations)} />
        <StatTile label="Kinds of work" value={fmtInt(surfaces.length)} />
      </div>

      <div className="mt-4 rounded-xl border border-neutral-800 p-5">
        <div className="space-y-2.5">
          {surfaces.map((s) => (
            <div key={s.label} className="flex items-center gap-3">
              <div className="w-44 shrink-0 truncate text-sm text-neutral-200">{s.label}</div>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-900">
                <div
                  className="h-full rounded-full bg-sky-600/80"
                  style={{ width: `${max > 0 ? Math.max(4, (s.runs / max) * 100) : 0}%` }}
                />
              </div>
              <div className="w-12 shrink-0 text-right text-sm tabular-nums text-neutral-400">
                {fmtInt(s.runs)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

function PostureSection({ posture }: { posture: PostureDigest }) {
  if (!posture.available || posture.headlines.length === 0) {
    return (
      <Section title="Posture changes">
        <EmptyRow>Posture is recorded once a day. Changes show here after the second day.</EmptyRow>
      </Section>
    );
  }

  return (
    <Section title="Posture changes">
      <div className="rounded-xl border border-neutral-800 p-2">
        <div className="grid gap-px sm:grid-cols-2">
          {posture.headlines.map((h) => (
            <PostureRow key={h.key} headline={h} />
          ))}
        </div>
      </div>
      <div className="mt-2 text-[13px] text-neutral-500">
        Movement over {posture.windowDays} {posture.windowDays === 1 ? "day" : "days"}
      </div>
    </Section>
  );
}

function PostureRow({ headline }: { headline: PostureHeadline }) {
  const { current, delta, direction, lowerIsBetter } = headline;
  // "good" when the metric moved in the operator's favor.
  const good =
    delta === null || delta === 0
      ? null
      : lowerIsBetter
        ? delta < 0
        : delta > 0;

  const tone =
    good === null
      ? { text: "text-neutral-400", icon: "text-neutral-500" }
      : good
        ? { text: "text-emerald-300", icon: "text-emerald-400" }
        : { text: "text-amber-300", icon: "text-amber-400" };

  const Arrow = direction === "up" ? ArrowUp : direction === "down" ? ArrowDown : Minus;

  return (
    <div className="flex items-center justify-between gap-3 rounded-md px-4 py-3">
      <div className="min-w-0">
        <div className="truncate text-sm text-neutral-200">{headline.label}</div>
        <div className="text-[13px] text-neutral-500">
          now {current === null ? "—" : fmtInt(current)}
        </div>
      </div>
      <div className={`flex shrink-0 items-center gap-1.5 text-sm tabular-nums ${tone.text}`}>
        <Arrow className={`h-4 w-4 ${tone.icon}`} strokeWidth={2} />
        {delta === null ? "—" : signed(delta)}
      </div>
    </div>
  );
}
