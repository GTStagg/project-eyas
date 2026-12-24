#!/usr/bin/env node
// Tests for the decision log: how verdicts, approvals and results become one
// record, the lasting approval table, and the export. Temp database, made-up
// names. Run: npm run test:decisions
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.env.DEC_TEST_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "decisions-"));
  const res = spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), import.meta.filename], {
    env: { ...process.env, DEC_TEST_CHILD: "1", FALCON_DATA_DIR: dir, AUTH_SESSION_SECRET: "test-secret-test-secret-test-secret-0123456789" },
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

const { outcomeOf, isPreview, keepInput } = await imp("lib/decisions/outcome.ts");
const { investigationDecisions, approvalDecision, resultOf, toCsv, csvCell } = await imp("lib/decisions/log.ts");
const { bootstrapDb } = await imp("lib/db/bootstrap.ts");

console.log("what an answer means");
check("an error is a failure", outcomeOf("boom", true).status === "failed");
check("ok:false is a failure even when the call itself worked", outcomeOf('{"ok":false,"error":"no such host"}', false).detail === "no such host");
check("a cut-off older record still shows its failure", outcomeOf('{\n  "ok": false,\n  "error": "x…[truncated', false).status === "failed");
check("part of it failing isn't success", outcomeOf('{"ok":true,"failed":["a"]}', false).status === "partial");
check("no error is only that", outcomeOf('{"ok":true,"failed":[],"errors":[]}', false).status === "returned" && outcomeOf("done", false).status === "returned");
check("a script is a preview until told otherwise", isPreview("extras_rtr_run_cleanup", {}) && !isPreview("extras_rtr_run_cleanup", { dry_run: false }) && !isPreview("falcon_contain_hosts", {}));
check("long input is cut, short input isn't", keepInput({ a: "x".repeat(5000), b: ["y"] }).a.length < 1100 && keepInput({ b: ["y"] }).b[0] === "y");

const AID = "a".repeat(32);
const step = (id, kind, args = {}) => ({ id, kind, tool: kind === "contain_host" ? "falcon_contain_hosts" : "falcon_update_detections", args, title: kind === "contain_host" ? "Isolate" : "Mark", target: "HOST-1", why: "", impact: "", undo: "", check: "" });
const tp = step("s1", "resolve_detections", { ids: ["d1"], add_tags: ["true_positive"], status: "in_progress" });
const iso = step("s2", "contain_host", { ids: [AID] });
const report = { headline: "Real", verdict: "true_positive", confidence: "high" };
const plan = (over = {}) => ({ id: "p1", hash: "h1", status: "done", steps: [tp, iso], approvedStepIds: ["s1"], results: [{ stepId: "s1", status: "confirmed", detail: "ok", at: 3 }], approvedAt: 2, matching: false, ...over });
const inv = (over = {}) => ({ id: "inv1", title: "HOST-1", aid: AID, hostname: "HOST-1", createdAt: 1, status: "ready", report, events: [], plans: [], ...over });
const ev = (id, kind, detail = {}, at = id) => ({ id, at, kind, detail });

console.log("one decision, one entry");
{
  const [d, ...rest] = investigationDecisions(inv({ events: [ev(1, "report"), ev(2, "plan_approved", { hash: "h1" }), ev(3, "decided", { verdict: "true_positive" })], plans: [plan()] }));
  check("approving a plan and the verdict it records are one entry", rest.length === 0 && d.answer === "approved" && d.verdict === "true_positive");
  check("it agrees with the AI", d.agreed === true && d.proposal.verdict === "true_positive");
  check("a step that wasn't approved is shown as left out", d.changes[1].status === "left_out" && d.result === "confirmed");
}
{
  const fp = plan({ steps: [step("s1", "resolve_detections", { add_tags: ["false_positive"] })] });
  const r = investigationDecisions(inv({ events: [ev(1, "report"), ev(2, "decided", { verdict: "false_positive", note: "Known tool" }), ev(3, "plan_approved", { hash: "h1" })], plans: [fp] }));
  check("a verdict given first joins the approval that carries it out", r.length === 1 && r[0].note === "Known tool" && r[0].answer === "approved");
  check("a different verdict shows as different", r[0].agreed === false);
}
{
  const r = investigationDecisions(inv({ events: [ev(1, "report"), ev(2, "decided", { verdict: "inconclusive" }), ev(3, "decided", { verdict: "true_positive" }), ev(4, "plan_approved", { hash: "h1" })], plans: [plan()] }));
  check("a changed mind stays in the log", r.length === 2 && r[0].verdict === "inconclusive" && r[0].answer === "verdict" && r[1].answer === "approved");
}
{
  const r = investigationDecisions(inv({ report: null, events: [ev(1, "decided", { verdict: "true_positive" }), ev(2, "plan_approved", { hash: "h1" })], plans: [plan()] }));
  check("a verdict from Today has no AI proposal", r.length === 1 && r[0].proposal === null && r[0].agreed === null && r[0].source === "today" && !r[0].href);
}
{
  const more = plan({ id: "p2", hash: "h2", matching: true, approvedAt: 5 });
  const r = investigationDecisions(inv({ events: [ev(1, "report"), ev(2, "plan_approved", { hash: "h1" }), ev(3, "decided", { verdict: "true_positive" }), ev(5, "plan_approved", { hash: "h2" })], plans: [plan(), more] }));
  check("a follow-up is its own decision, not the AI's", r.length === 2 && r[1].proposal === null && r[1].title.endsWith("more of the same"));
}
{
  const r = investigationDecisions(inv({ events: [ev(1, "report")] }));
  check("a proposal nobody answered is listed as open", r.length === 1 && r[0].answer === "open" && r[0].result === "none");
  check("a failed run with no report isn't a decision", investigationDecisions(inv({ report: null, status: "failed" })).length === 0);
  const cut = investigationDecisions(inv({ events: [ev(2, "plan_approved", { hash: "h1" })], plans: [plan({ status: "interrupted", results: [] })] }));
  check("a plan cut off partway is unclear, not done", cut[0].changes[0].status === "unknown" && cut[0].result === "problem");
}
check("accepted is not confirmed", resultOf([{ title: "", status: "confirmed" }, { title: "", status: "sent" }]) === "accepted");
check("a preview changed nothing", resultOf([{ title: "", status: "preview" }]) === "none");

console.log("approvals in a conversation");
const ask = (over) => approvalDecision({ toolUseId: "t1", at: 1, source: "chat", tool: "falcon_contain_hosts", input: { ids: [AID] }, answer: "allow", outcome: { status: "returned" }, ...over }, (a) => (a === AID ? "HOST-1" : undefined));
check("no error is never called confirmed", ask({}).changes[0].status === "returned" && ask({}).result === "accepted");
check("the host is named", ask({}).host.hostname === "HOST-1");
check("refused and unanswered ran nothing", ask({ answer: "deny", outcome: null }).result === "none" && ask({ answer: "timeout", outcome: null }).answer === "unanswered");
check("approved with no answer back is unclear", ask({ outcome: null }).result === "problem");
check("an unknown request is named without its raw name", ask({ tool: "falcon_new_thing" }).title === "New thing");

console.log("export");
check("a formula can't run in a spreadsheet", ["=1+1", "+1", "-1", "@x", " =1"].every((v) => csvCell(v).replace(/^"/, "").startsWith("'")));
check("commas, quotes and line breaks are kept in one cell", csvCell('a,"b"\nc') === '"a,""b""\nc"');
{
  const csv = toCsv([...investigationDecisions(inv({ events: [ev(2, "plan_approved", { hash: "h1" })], plans: [plan()] })), ask({})]);
  const lines = csv.trimEnd().split("\r\n");
  const cols = lines[0].split(",").length;
  check("one line per change, every line as wide as the heading", lines.length === 4 && lines.every((l) => l.split(",").length === cols), lines.map((l) => l.split(",").length));
}

console.log("the stored record");
{
  const boot = await bootstrapDb();
  check("database ready", boot.ok, boot);
  const { rawDb } = await imp("lib/db/client.ts");
  const { recordAnswer, recordResult } = await imp("lib/decisions/record.ts");
  const { loadDecisions } = await imp("lib/decisions/load.ts");
  const { getActiveEnvironmentId } = await imp("lib/config/environments.ts");
  const env = getActiveEnvironmentId();
  recordAnswer({ id: "t1", tool: "falcon_contain_hosts", sessionId: "s" }, "allow", { ids: [AID] });
  recordResult({ id: "t1", tool: "falcon_contain_hosts", sessionId: "s" }, '{"ok":true}', false);
  recordAnswer({ id: "t2", tool: "falcon_add_ioc", sessionId: "s" }, "deny", { value: "example.test", type: "domain" });
  const { decisions } = await loadDecisions(env, 0);
  check("answers and results come back as one entry each", decisions.length === 2 && decisions.some((d) => d.changes[0].status === "returned") && decisions.some((d) => d.answer === "refused"), decisions);
  check("another environment sees none of it", (await loadDecisions("env_other", 0)).decisions.length === 0);
  check("a later start leaves them out", (await loadDecisions(env, Date.now() + 1000)).decisions.length === 0);
  const refuses = (sql) => {
    try {
      rawDb().prepare(sql).run();
      return false;
    } catch (e) {
      return /append-only/.test(e.message);
    }
  };
  check("the record can't be changed or removed", refuses("UPDATE chat_approvals SET tool = 'x'") && refuses("DELETE FROM chat_approvals"));
}

console.log(`::result:: failed=${failed}`);
process.exit(0);
