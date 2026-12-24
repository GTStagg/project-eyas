#!/usr/bin/env node
// Tests for the spread map: what may go into a Falcon filter, the order hosts
// and accounts were reached in, and what it must not claim. Pure, made-up
// names. Run: npm run test:spread
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.env.SPREAD_TEST_CHILD) {
  const res = spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), import.meta.filename], {
    env: { ...process.env, SPREAD_TEST_CHILD: "1" },
    encoding: "utf8",
  });
  process.stdout.write(res.stdout ?? "");
  if (res.stderr?.trim()) process.stderr.write(res.stderr);
  process.exit((res.stdout ?? "").includes("::result:: failed=0") ? 0 : 1);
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

const { parseSpread, spreadFilter, spreadQuery, shapeSpread, took } = await imp("lib/spread.ts");
const { clusterCampaigns } = await imp("lib/queue/campaigns.ts");
const { relatedCampaign } = await imp("lib/investigations/subjects.ts");

const SHA = "ab".repeat(32);
const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const SINCE = "2026-12-01T00:00:00.000Z";

console.log("what may be asked");
check("a hash, an account and a command are fine", parseSpread("file", [SHA]) && parseSpread("account", ["CORP\\casey"])?.values[0] === "casey" && parseSpread("command", ["tool.exe"], "Ingress Tool Transfer"));
for (const bad of ["a'b", "a*", "a\\b", "a],x:['", "", 5, null]) check(`refused as a file name: ${JSON.stringify(bad)}`, parseSpread("command", [bad], "Phishing") === null);
check("a technique with a quote is refused", parseSpread("command", ["a.exe"], "x'+status:'new") === null && parseSpread("command", ["a.exe"]) === null);
check("techniques with a slash or colon are fine", parseSpread("command", ["a.exe"], "Registry Run Keys / Startup Folder") && parseSpread("command", ["a.exe"], "Valid Accounts: Cloud"));
check("one bad value refuses them all, and there's a limit", parseSpread("account", ["ok", "a'b"]) === null && parseSpread("account", ["a", "b", "c", "d", "e", "f"]) === null && parseSpread("host", [A]) === null);
{
  const a = parseSpread("command", ["Tool.exe", "tool.exe"], "Phishing");
  check("every spelling goes into the filter", spreadFilter(a, SINCE) === `product:'epp'+created_timestamp:>'${SINCE}'+filename:['Tool.exe','tool.exe']+technique:'Phishing'`, spreadFilter(a, SINCE));
  const q = new URLSearchParams(spreadQuery(a));
  check("the address reads back the same", JSON.stringify(parseSpread(q.get("kind"), q.getAll("value"), q.get("technique"))) === JSON.stringify(a));
}

console.log("order");
const one = (value) => ({ buckets: [{ key: "", count: 0, value, sub: {} }], rest: 0 });
const names = (list, rest = 0) => ({ buckets: list.map(([key, first]) => ({ key, count: 1, sub: first ? { first: one(first) } : {} })), rest });
const host = (key, name, first, last, users = [], tactics = [], count = 2, file = "tool.exe") => ({ key, count, sub: { first: one(first), last: one(last), name: names([[name]]), file: names([[file]]), tactic: names(tactics.map((t) => [t])), user: names(users) } });
{
  const s = shapeSpread({ kind: "file", values: [SHA] }, [
    host(B, "WS-2", 500, 900, [["casey", 700], ["ADMIN", 500]], ["Lateral Movement"], 9),
    host(A, "WS-1", 100, 200, [["WS-1$", 100], ["admin", 150], ["SYSTEM", 100]], ["Execution"]),
    host(C, "WS-3", 500, 500, [["WS-1$", 500]]),
  ], 4);
  check("hosts are in order of first detection, not of count", s.hosts.map((h) => h.hostname).join() === "WS-1,WS-2,WS-3", s.hosts);
  check("accounts too, matched whatever the capitals", s.accounts.map((a) => `${a.name.toLowerCase()}:${a.aids.length}:${a.first}`).join() === "admin:2:150,ws-1$:1:500,casey:1:700", s.accounts);
  check("a computer's own account is not a person", s.hosts[0].own && s.hosts[0].accounts.join() === "admin");
  check("another computer's account is worth showing", s.hosts[2].accounts.includes("WS-1$") && !s.hosts[2].own);
  check("lateral movement only where Falcon says so", s.hosts.filter((h) => h.lateral).length === 1 && s.hosts[1].lateral);
  check("what was left out counts and is said", s.detections === 17 && s.leftOut === 4);
  check("isolation is unknown until Falcon answers", s.hosts.every((h) => h.isolated === null));
  check("its file is named", s.file === "tool.exe" && s.builtIn === false);
}
check("a Windows program is marked", shapeSpread({ kind: "file", values: [SHA] }, [host(A, "WS-1", 1, 1, [], [], 1, "PowerShell.exe")], 0).builtIn && shapeSpread({ kind: "command", values: ["CMD.exe"], technique: "x" }, [], 0).builtIn);
check("an account has no file", shapeSpread({ kind: "account", values: ["casey"] }, [host(A, "WS-1", 1, 1)], 0).file === undefined);
check("a host without an id or a time is dropped", shapeSpread({ kind: "file", values: [SHA] }, [host("", "x", 1, 1), { key: A, count: 1, sub: {} }], 0).hosts.length === 0);
check("times read well", took(0) === "1 min" && took(5_400_000) === "2 h" && took(3 * 86_400_000) === "3 days");

console.log("from linked hosts");
{
  const d = (n, aid, over) => ({ source: "epp", composite_id: `d${n}`, severity: 70, device: { device_id: aid, hostname: `WS-${n}` }, created_timestamp: SINCE, ...over });
  const command = clusterCampaigns([d(1, A, { filename: "Tool.exe", technique: "Phishing" }), d(2, B, { filename: "tool.exe", technique: "Phishing" })], new Set())[0];
  check("a command keeps how Falcon spells it", command.type === "shared_command" && command.spread.values.join() === "Tool.exe,tool.exe" && command.spread.technique === "Phishing", command);
  const user = clusterCampaigns([d(1, A, { user_name: "Casey", tactic: "Lateral Movement" }), d(2, B, { user_name: "casey" })], new Set())[0];
  check("so does an account", user.type === "lateral_movement" && user.spread.values.join() === "Casey,casey", user);
  const odd = clusterCampaigns([d(1, A, { filename: "it's.exe", technique: "Phishing" }), d(2, B, { filename: "it's.exe", technique: "Phishing" })], new Set())[0];
  check("one that can't be asked has no map, and is still listed", odd.host_count === 2 && odd.spread === undefined);
  const rel = relatedCampaign({ aid: A, detections: [] }, [command]);
  check("Today's link opens the same map", rel.spread === command.spread && rel.others.length === 1);
}

console.log(`::result:: failed=${failed}`);
process.exit(0);
