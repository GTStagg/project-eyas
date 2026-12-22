import { EmptyRow, Section, StatTile } from "@/components/ui";
import { AlertTriangle } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHero from "@/components/PageHero";
import { summarizeCost } from "@/lib/cost/log";
import { pricingFor } from "@/lib/cost/pricing";
import { getAnthropicModel } from "@/lib/llm/anthropic";

export const dynamic = "force-dynamic";

const SURFACE_LABEL: Record<string, string> = {
  chat: "Chat",
  briefing: "Briefing",
  investigate: "Investigate",
  ngsiem: "NGSIEM",
  "ngsiem-playbook": "NGSIEM playbook",
  "triage-vulns": "Vuln triage",
};

function fmtUSD(n: number, dp = 4): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toFixed(dp)}`;
  return `$${n.toFixed(2)}`;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function fmtInt(n: number): string {
  return n.toLocaleString("en-US");
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export default async function CostPage() {
  // Aggregated in SQLite (see summarizeCost) — no full-table read / per-row
  // JSON.parse on the event loop. surfaceRows/modelRows/days/recent keep the
  // shapes the JSX below already binds to.
  const { totals, days, bySurface: surfaceRows, byModel: modelRows, recent } =
    summarizeCost();

  const avgPerDay = days.length > 0 ? totals.cost / days.length : 0;
  const projectedMonthly = avgPerDay * 30;

  const todayKey = new Date().toISOString().slice(0, 10);
  const todaySpend = days.find((d) => d.day === todayKey)?.cost ?? 0;
  const budgetEnv = process.env.DAILY_COST_BUDGET_USD;
  const dailyBudget = budgetEnv ? Number.parseFloat(budgetEnv) : NaN;
  const budgetActive = Number.isFinite(dailyBudget) && dailyBudget > 0;

  const currentModel = getAnthropicModel();
  const currentPricing = pricingFor(currentModel);

  return (
    <AppShell title="Cost">
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-8">
          <PageHero eyebrow="Cost" title="What Claude has cost so far, and where it went." />

          {budgetActive && (
            <BudgetBanner today={todaySpend} budget={dailyBudget} />
          )}

          {totals.turns === 0 ? (
            <EmptyRow>Nothing spent yet.</EmptyRow>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile label="Spent so far" value={fmtUSD(totals.cost)} sub={`${fmtInt(totals.turns)} ${totals.turns === 1 ? "request" : "requests"}`} />
                <StatTile label="Average on days used" value={fmtUSD(avgPerDay)} sub={`${days.length} ${days.length === 1 ? "day" : "days"}`} />
                <StatTile label="Month at that rate" value={fmtUSD(projectedMonthly)} sub="If used every day" />
                <StatTile
                  label="Tokens"
                  value={compact.format(totals.input + totals.output + totals.cacheRead + totals.cacheWrite)}
                  sub={`${compact.format(totals.output)} written by Claude, ${compact.format(totals.cacheRead)} reused from cache`}
                />
              </div>

              <Section title="Spend per day">
                <DayChart days={days} />
              </Section>

              <Section title="Where it went">
                <SimpleTable
                  rows={surfaceRows.map((s) => [
                    SURFACE_LABEL[s.surface] ?? s.surface,
                    fmtInt(s.turns),
                    fmtUSD(s.cost),
                    pctBar(s.cost, totals.cost),
                  ])}
                  headers={["Used for", "Requests", "Cost", "Share"]}
                />
              </Section>

              <Section title="By model">
                <SimpleTable
                  rows={modelRows.map((m) => [
                    m.model,
                    fmtInt(m.turns),
                    fmtUSD(m.cost),
                    pctBar(m.cost, totals.cost),
                  ])}
                  headers={["Model", "Requests", "Cost", "Share"]}
                />
              </Section>

              <Section title="Latest requests">
                <div className="overflow-x-auto rounded-xl border border-neutral-800">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="text-[13px] text-neutral-400">
                      <tr>
                        <th className="px-4 py-3 font-medium">Time</th>
                        <th className="px-4 py-3 font-medium">Used for</th>
                        <th className="px-4 py-3 font-medium">Model</th>
                        <th className="px-4 py-3 font-medium text-right">Steps</th>
                        <th className="px-4 py-3 font-medium text-right">In</th>
                        <th className="px-4 py-3 font-medium text-right">Out</th>
                        <th className="px-4 py-3 font-medium text-right">Cache read / write</th>
                        <th className="px-4 py-3 font-medium text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map((r, i) => (
                        <tr
                          key={`${r.ts}-${i}`}
                          className="border-t border-neutral-800"
                        >
                          <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-neutral-500">
                            {fmtTime(r.ts)}
                          </td>
                          <td className="px-4 py-2.5 text-neutral-200">
                            {SURFACE_LABEL[r.surface] ?? r.surface}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-sm text-neutral-400">
                            {r.model}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-neutral-300">
                            {r.iterations ?? 1}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-neutral-300">
                            {fmtInt(r.usage.input_tokens ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-neutral-300">
                            {fmtInt(r.usage.output_tokens ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-neutral-500">
                            {fmtInt(r.usage.cache_read_input_tokens ?? 0)} / {fmtInt(r.usage.cache_creation_input_tokens ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-neutral-100">
                            {fmtUSD(r.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            </>
          )}

          <Section title="Prices">
            <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-5">
              <div className="text-sm text-neutral-400">
                Current model: <span className="font-mono text-neutral-200">{currentModel}</span>
              </div>
              {currentPricing ? (
                <div className="mt-3 grid gap-4 text-sm sm:grid-cols-4">
                  <PriceCell label="Input" value={`$${currentPricing.input.toFixed(2)} per million`} />
                  <PriceCell label="Output" value={`$${currentPricing.output.toFixed(2)} per million`} />
                  <PriceCell label="Cache write" value={`$${currentPricing.cacheWrite.toFixed(2)} per million`} />
                  <PriceCell label="Cache read" value={`$${currentPricing.cacheRead.toFixed(2)} per million`} />
                </div>
              ) : (
                <p className="mt-2 text-sm text-amber-300">
                  There&apos;s no price on file for this model, so its cost shows as $0.
                </p>
              )}
            </div>
          </Section>
        </div>
      </main>
    </AppShell>
  );
}

function DayChart({ days }: { days: Array<{ day: string; cost: number; turns: number }> }) {
  if (days.length === 0) {
    return (
      <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-5 text-sm text-neutral-500">
        Nothing yet.
      </div>
    );
  }
  const max = Math.max(...days.map((d) => d.cost), 0.000001);
  return (
    <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-5">
      <div className="flex items-end gap-2 overflow-x-auto pb-1" style={{ minHeight: 180 }}>
        {days.map((d) => {
          const h = Math.max(2, (d.cost / max) * 140);
          return (
            <div key={d.day} className="group/bar flex shrink-0 flex-col items-center gap-2" style={{ width: 56 }}>
              <div className="text-xs tabular-nums text-neutral-400">
                {fmtUSD(d.cost)}
              </div>
              <div
                className="w-full rounded-t bg-sky-600/80"
                style={{ height: h }}
                title={`${d.day} · ${d.turns} ${d.turns === 1 ? "turn" : "turns"} · ${fmtUSD(d.cost)}`}
              />
              <div className="text-xs tabular-nums text-neutral-500">{d.day.slice(5)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SimpleTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<Array<React.ReactNode>>;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-800">
      <table className="w-full text-left text-sm">
        <thead className="text-[13px] text-neutral-400">
          <tr>
            {headers.map((h, i) => (
              <th key={i} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-t border-neutral-800">
              {row.map((cell, ci) => (
                <td key={ci} className="px-4 py-2.5 text-neutral-200">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function pctBar(value: number, total: number): React.ReactNode {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-32 overflow-hidden rounded-full bg-neutral-900">
        <div
          className="h-full bg-sky-600/80"
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <span className="tabular-nums text-neutral-400">{pct.toFixed(1)}%</span>
    </div>
  );
}

function BudgetBanner({ today, budget }: { today: number; budget: number }) {
  const pct = budget > 0 ? (today / budget) * 100 : 0;
  const tier = pct >= 100 ? "over" : pct >= 75 ? "warn" : "ok";
  const palette =
    tier === "over"
      ? {
          ring: "border-red-900/70 bg-red-950/40",
          icon: "text-red-300",
          bar: "from-red-700 to-red-500",
          headline: "text-red-200",
          label: "Over today's budget",
        }
      : tier === "warn"
        ? {
            ring: "border-amber-900/70 bg-amber-950/30",
            icon: "text-amber-300",
            bar: "from-amber-600 to-amber-400",
            headline: "text-amber-200",
            label: "Approaching budget",
          }
        : {
            ring: "border-emerald-900/60 bg-emerald-950/20",
            icon: "text-emerald-300",
            bar: "from-emerald-700 to-emerald-500",
            headline: "text-emerald-200",
            label: "Within budget",
          };
  return (
    <div className={`rounded-lg border px-5 py-4 ${palette.ring}`}>
      <div className="flex items-center gap-3">
        <AlertTriangle className={`h-5 w-5 shrink-0 ${palette.icon}`} strokeWidth={1.75} />
        <div className="flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <div className={` text-[13px] font-semibold ${palette.headline}`}>
              {palette.label}
            </div>
            <div className="tabular-nums text-neutral-300">
              <span className={palette.headline}>{fmtUSD(today)}</span>
              <span className="text-neutral-500"> / {fmtUSD(budget)}</span>
              <span className="text-neutral-500"> · {pct.toFixed(0)}%</span>
            </div>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
            <div
              className={`h-full bg-gradient-to-r ${palette.bar}`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs text-neutral-500">
            A reminder only. Nothing is stopped when you go over.
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="mt-1 font-mono text-sm text-neutral-200">{value}</div>
    </div>
  );
}
