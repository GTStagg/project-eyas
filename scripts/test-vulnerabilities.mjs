#!/usr/bin/env node
// Tests for lib/vulnerabilities/signals.ts: what counts as being exploited, and
// what counts as a fix. Run: npm run test:vulnerabilities
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.VULN_TEST_CHILD) {
  const r = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/tsx/dist/cli.mjs"), "--test", fileURLToPath(import.meta.url)],
    { cwd: root, stdio: "inherit", env: { ...process.env, VULN_TEST_CHILD: "1" } },
  );
  process.exit(r.status ?? 1);
}

const { test } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const { isBeingExploited, isRealFix } = await import("../lib/vulnerabilities/signals.ts");

test("being exploited means known attacks, not a high predicted risk", () => {
  assert.equal(isBeingExploited({ cve: { cisa_info: { is_cisa_kev: true } } }), true);
  assert.equal(isBeingExploited({ cve: { exploit_status: 90 } }), true);
  assert.equal(isBeingExploited({ cve: { exploit_status: 60 } }), false);
  assert.equal(isBeingExploited({ cve: { exprt_rating: "CRITICAL" } }), false);
  assert.equal(isBeingExploited({}), false);
});

test("a remediation that says there is no fix isn't one", () => {
  assert.equal(isRealFix({ title: "Update Example App", action: "Update to 2.0" }), true);
  assert.equal(isRealFix({ title: "No fix available" }), false);
  assert.equal(isRealFix({ action: "No vendor remediation" }), false);
  assert.equal(isRealFix({ title: "Update Notepad" }), true);
  assert.equal(isRealFix(undefined), false);
});
