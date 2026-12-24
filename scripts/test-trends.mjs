#!/usr/bin/env node
// Tests for the trends on Scorecard: Falcon's grouped counts, days in local
// time, gaps in the daily record, when it runs, and that counts from an older
// version are never compared. Temp database. Run: npm run test:trends
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.env.TREND_TEST_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "trends-"));
  const res = spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), import.meta.filename], {
    env: { ...process.env, TREND_TEST_CHILD: "1", TZ: "America/Los_Angeles", FALCON_DATA_DIR: dir, AUTH_SESSION_SECRET: "test-secret-test-secret-test-secret-0123456789" },
    encoding: "utf8",
  });
  process.stdout.write(res.stdout ?? "");
  if (res.stderr?.trim()) process.stderr.write(res.stderr);
  rmSync(dir, { recursive: true, force: true });
  const m = (res.stdout ?? "").match(/::result:: failed=(\d+)/);
  process.exit(m && m[1] === "0" ? 0 : 1);
}

const Module = (await import("node:module")).default;
const stub = join(process.cwd(), "node_modules/next/dist/compiled/server-only/empty.js");
const orig = Module._resolveFilename;
Module._resolveFilename = function (r, ...rest) {
  return r === "server-only" ? stub : orig.call(this, r, ...rest);
};
const imp = (rel) => import(pathToFileURL(join(process.cwd(), rel)).href);

let failed = 0;
const check = (label, ok, detail) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok || detail === undefined ? "" : ` (${JSON.stringify(detail)})`}`);
  if (!ok) failed++;
};

const { shapeAggregate } = await imp("lib/mcp/aggregate-shape.ts");
const { toHours, toDays } = await imp("lib/scorecard/daily.ts");
const { toPoints, change, PANELS } = await imp("lib/posture/series.ts");
const { due, MAX_TRIES } = await imp("lib/posture/due.ts");
const { emptyPostureMetrics, POSTURE_SCHEMA_VERSION } = await imp("lib/posture/types.ts");

const at = (s) => Date.parse(s);
const HOUR = 3_600_000;

console.log("grouped counts");
{
  const a = shapeAggregate(JSON.stringify({ name: "alert_aggregation", sum_other_doc_count: 7, buckets: [{ label: "h1", count: 3, sub_aggregates: [{ name: "first", buckets: [{ count: 0, value: 5 }] }, { name: "users", sum_other_doc_count: 2, buckets: [{ label: "u", count: 1 }] }] }] }));
  check("groups, nested groups and what was left out are read", a.ok && a.rest === 7 && a.buckets[0].sub.first.buckets[0].value === 5 && a.buckets[0].sub.users.rest === 2);
  const none = shapeAggregate('{"name":"alert_aggregation","buckets":null,"sum_other_doc_count":0}');
  check("nothing found is an empty answer", none.ok && none.buckets.length === 0);
  const denied = shapeAggregate('{"error":"Permission denied.","details":{"status_code":403},"required_scopes":["Alerts:read"]}');
  check("no access isn't an empty answer", denied.ok && denied.scope_pending === true);
  check("an error isn't an empty answer", shapeAggregate('{"error":"Failed to aggregate detections: Invalid request.","details":{"status_code":400}}').ok === false && shapeAggregate("nonsense").ok === false);
}

console.log("days");
{
  const now = at("2026-12-23T20:00:00Z"); // noon in Los Angeles
  const b = (iso, n, sev = {}) => ({ key: String(at(iso)), count: n, sub: { severity: { rest: 0, buckets: Object.entries(sev).map(([key, count]) => ({ key, count, sub: {} })) } } });
  const hours = toHours([b("2026-12-23T07:00:00Z", 2, { Critical: 2 }), b("2026-12-23T08:00:00Z", 5, { High: 3 }), b("2026-12-22T08:00:00Z", 0)]);
  check("empty hours are dropped, unnamed severities aren't", hours.length === 2 && hours[1][5] === 2, hours);
  const days = toDays(hours, 30, now);
  check("an hour before midnight belongs to the day before", days.at(-2).total === 2 && days.at(-1).total === 5, days.slice(-2));
  check("every day is there, the empty ones too", days.length === 30 && days[0].total === 0);
  const spring = toDays([], 30, at("2027-03-20T20:00:00Z"));
  check("a clock change neither skips nor repeats a day", new Set(spring.map((d) => new Date(d.at).toDateString())).size === 30 && spring.every((d) => new Date(d.at).getHours() === 0));
}

console.log("the daily record");
{
  const now = at("2026-12-23T20:00:00Z");
  const rec = (iso, open) => ({ at: at(iso), metrics: { ...emptyPostureMetrics(), detections: { ...emptyPostureMetrics().detections, open } } });
  const read = PANELS.find((p) => p.key === "open").read;
  const pts = toPoints([rec("2026-12-23T18:00:00Z", 4), rec("2026-12-20T18:00:00Z", 9), rec("2026-12-21T18:00:00Z", 8), rec("2026-12-21T19:00:00Z", 7)], read, 30, now);
  check("it starts at the first record", pts.length === 4 && pts[0].value === 9);
  check("a missing day is a gap, not zero", pts[2].value === null);
  check("the last record of a day counts", pts[1].value === 7);
  check("the change is between the first and last known days", change(pts).delta === -5);
  check("nothing recorded is no line", toPoints([], read, 30, now).length === 0 && change([]) === null);
  check("a day Falcon didn't answer is a gap", toPoints([rec("2026-12-22T18:00:00Z", 1), rec("2026-12-23T18:00:00Z", null)], read, 30, now).at(-1).value === null);
}
{
  const now = at("2026-12-23T20:00:00Z");
  const d = (o) => due({ now, lastAt: null, tries: 0, triedAt: 0, ...o });
  check("due when today has none", d({}) && d({ lastAt: now - 24 * HOUR }));
  check("once a day", !d({ lastAt: now - HOUR }));
  check("a failure waits an hour, then stops for the day", !d({ tries: 1, triedAt: now - 60_000 }) && d({ tries: 1, triedAt: now - 2 * HOUR }) && !d({ tries: MAX_TRIES, triedAt: now - 9 * HOUR }));
}

console.log("stored");
{
  const { bootstrapDb } = await imp("lib/db/bootstrap.ts");
  check("database ready", (await bootstrapDb()).ok);
  const { recordIfDue, recordStatus } = await imp("lib/posture/daily.ts");
  const { getActiveEnvironmentId } = await imp("lib/config/environments.ts");
  check("a fresh install records nothing and doesn't fail", (await recordIfDue()) === null && recordStatus(getActiveEnvironmentId()).ready === false);
  const { rawDb } = await imp("lib/db/client.ts");
  const { getRecords, getRecentSnapshots } = await imp("lib/posture/trend.ts");
  const add = rawDb().prepare("INSERT INTO posture_snapshots (captured_at, env_id, schema_version, metrics_json, partial) VALUES (?, ?, ?, ?, 0)");
  const today = new Date().toISOString();
  add.run(today, "a", POSTURE_SCHEMA_VERSION - 1, "{}");
  check("one from an older version doesn't count as today's", getRecentSnapshots("a", 1).length === 0);
  add.run(today, "a", POSTURE_SCHEMA_VERSION, JSON.stringify(emptyPostureMetrics()));
  add.run(today, "b", POSTURE_SCHEMA_VERSION, JSON.stringify(emptyPostureMetrics()));
  check("numbers counted the old way are never charted beside new ones", getRecords("a", 0).length === 1);
  const store = await imp("lib/config/store.ts");
  check("recording is on until it's turned off", store.getDailyRecord() === true);
  await store.mutateSettings((s) => ({ ...s, environments: s.environments.map((e) => ({ ...e, name: "Test" })) }));
  store.setDailyRecord(false);
  await store.mutateSettings((s) => ({ ...s, environments: s.environments.map((e) => ({ ...e, name: "Test 2" })) }));
  check("off stays off when other settings are saved", store.getDailyRecord() === false);
  check("the change is in the settings history", (await store.readAuditLog()).filter((e) => e.op === "daily_record").length === 1);
}

console.log(`::result:: failed=${failed}`);
process.exit(0);
