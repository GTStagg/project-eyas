#!/usr/bin/env node
// Tests for lib/cases: the /cases page loads within a time budget, reports
// exact counts, and tells a timeout, a Falcon error and a missing scope apart.
// Run as: node scripts/test-cases.mjs — re-spawns under tsx --test.

import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

if (!process.env.CASES_CHILD) {
  const r = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/tsx/dist/cli.mjs"), "--test", path.join(here, "test-cases.mjs")],
    { cwd: root, stdio: "inherit", env: { ...process.env, CASES_CHILD: "1" } },
  );
  process.exit(r.status ?? 1);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";

// parse.ts imports "server-only"; use Next's stub.
const stub = path.join(root, "node_modules/next/dist/compiled/server-only/empty.js");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function patched(request, ...rest) {
  if (request === "server-only") return stub;
  return origResolve.call(this, request, ...rest);
};

const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { loadCases, loadCaseCounts, CASE_ROW_LIMIT } = await load("lib/cases/load.ts");
const { caseSearch } = await load("lib/cases/search.ts");
const { normalizeCase } = await load("lib/cases/normalize.ts");

const envelope = (results, total) => JSON.stringify({ results, pagination: { total } });
const denied = JSON.stringify({
  error: "Permission denied. The API credentials don't have the required access.",
  details: { status_code: 403 },
});
const serverError = JSON.stringify({
  error: "Failed to perform operation: Server error.",
  details: { status_code: 500 },
});
const timeoutError = () => Object.assign(new Error("Request timed out"), { code: -32001 });

const TOTALS = { all: 1000, open: 600, unassigned: 300, high: 40 };
function countFor(filter) {
  if (!filter) return TOTALS.all;
  if (filter.startsWith("status:")) return TOTALS.open;
  if (filter.startsWith("assigned_to_name:")) return TOTALS.unassigned;
  return TOTALS.high;
}

/**
 * A fake tenant with its own clock. `msPerRow(i)` is how long Falcon takes over
 * row i; a page that needs longer than its timeout uses the timeout up and
 * throws, as the real client does. `page` can override a page's result.
 */
function tenant({ size = 1000, msPerRow = () => 1, page } = {}) {
  let clock = 0;
  const pages = [];
  const search = async (args, timeoutMs) => {
    if (args.limit === 1) return envelope([{ id: "c0" }], countFor(args.filter));
    const offset = args.offset ?? 0;
    pages.push({ offset, limit: args.limit, timeoutMs });
    const override = page?.(offset);
    if (override) return override;
    const rows = [];
    let cost = 0;
    for (let i = offset; i < Math.min(offset + args.limit, size); i++) {
      rows.push({ id: `c${i}`, name: `Case ${i}` });
      cost += msPerRow(i);
    }
    if (cost > timeoutMs) {
      clock += timeoutMs;
      throw timeoutError();
    }
    clock += cost;
    return envelope(rows, size);
  };
  return { search, now: () => clock, pages, elapsed: () => clock };
}

test("a fast tenant loads the full row limit in order, with exact counts", async () => {
  const t = tenant();
  const r = await loadCases(t.search, { now: t.now });
  assert.equal(r.kind, "ok");
  assert.equal(r.partial, false);
  assert.deepEqual(r.rows.map((c) => c.id), Array.from({ length: CASE_ROW_LIMIT }, (_, i) => `c${i}`));
  assert.deepEqual(r.counts, { total: 1000, open: 600, unassigned: 300, high_sev: 40 });
});

test("a tenant with few cases stops at the short page", async () => {
  const t = tenant({ size: 12 });
  const r = await loadCases(t.search, { now: t.now });
  assert.equal(r.rows.length, 12);
  assert.equal(r.partial, false);
  assert.equal(t.pages.length, 2);
});

test("slow older cases stop at the budget and keep what loaded", async () => {
  const t = tenant({ msPerRow: (i) => (i < 50 ? 5 : 1_000) });
  const r = await loadCases(t.search, { now: t.now, budgetMs: 12_000 });
  assert.equal(r.kind, "ok");
  assert.equal(r.partial, true);
  assert.ok(r.rows.length >= 30 && r.rows.length < CASE_ROW_LIMIT, String(r.rows.length));
  assert.equal(r.counts.total, 1000);
  assert.ok(t.elapsed() <= 12_000, String(t.elapsed()));
});

test("every page's timeout is what is left of the budget", async () => {
  const t = tenant({ msPerRow: () => 50 });
  await loadCases(t.search, { now: t.now, budgetMs: 5_000 });
  let spent = 0;
  for (const p of t.pages) {
    assert.equal(p.timeoutMs, 5_000 - spent);
    spent += p.limit * 50;
  }
});

test("a first page that never arrives is a timeout, not an empty list", async () => {
  const t = tenant({ msPerRow: () => 60_000 });
  const r = await loadCases(t.search, { now: t.now });
  assert.deepEqual(r, { kind: "timeout" });
  assert.equal(t.pages.length, 1);
});

test("the real MCP client's timeout is recognised as one", async () => {
  const server = new Server({ name: "slow", version: "0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(CallToolRequestSchema, (_req, extra) =>
    new Promise((resolve) => extra.signal.addEventListener("abort", () => resolve({ content: [] }))),
  );
  const client = new Client({ name: "test", version: "0" }, { capabilities: {} });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    // Counts share the client but not the short budget, so answer those here.
    const live = caseSearch(client);
    const r = await loadCases(
      (args, ms) => (args.limit === 1 ? Promise.resolve(envelope([], 0)) : live(args, ms)),
      { budgetMs: 50 },
    );
    assert.deepEqual(r, { kind: "timeout" });
  } finally {
    await client.close();
  }
});

test("a Falcon error on the first page is an error, on a later page a partial list", async () => {
  const first = tenant({ page: () => serverError });
  assert.equal((await loadCases(first.search, { now: first.now })).kind, "error");

  const later = tenant({ page: (offset) => (offset > 0 ? serverError : null) });
  const r = await loadCases(later.search, { now: later.now });
  assert.equal(r.kind, "ok");
  assert.equal(r.partial, true);
  assert.equal(r.rows.length, 5);
});

test("a missing scope is reported as such", async () => {
  assert.deepEqual(await loadCases(async () => denied), { kind: "scope_pending" });
  assert.equal((await loadCaseCounts(async () => denied)).scopePending, true);
});

test("case text that mentions a denial is not a missing scope", async () => {
  const text = envelope([{ id: "c1", description: "access denied: scope not permitted, unauthorized" }], 1);
  const r = await loadCases(async () => text);
  assert.equal(r.kind, "ok");
  assert.equal(r.rows.length, 1);
});

test("a row repeated across pages is kept once", async () => {
  const t = tenant({ page: (offset) => (offset === 5 ? envelope([{ id: "c4" }, { id: "c5" }], 7) : null) });
  const r = await loadCases(t.search, { now: t.now });
  assert.deepEqual(r.rows.map((c) => c.id), ["c0", "c1", "c2", "c3", "c4", "c5"]);
});

test("a count that can't be read is null, and doesn't fail the rows", async () => {
  const t = tenant();
  const r = await loadCases(
    async (args, ms) => {
      if (args.limit === 1 && args.filter?.startsWith("severity:")) throw timeoutError();
      if (args.limit === 1 && args.filter?.startsWith("status:")) return envelope([{ id: "x" }], null);
      return t.search(args, ms);
    },
    { now: t.now },
  );
  assert.equal(r.kind, "ok");
  assert.deepEqual(r.counts, { total: 1000, open: null, unassigned: 300, high_sev: null });
});

test("the assignee is read from the object Falcon returns", () => {
  const assignee = (assigned_to) => normalizeCase({ id: "c1", assigned_to })?.assigned_to_name;
  assert.equal(assignee({ uuid: "u1", email: "a@example.com", full_name: "Alex Example" }), "Alex Example");
  assert.equal(assignee({ uuid: "u1", email: "a@example.com", full_name: "" }), "a@example.com");
  assert.equal(assignee({ uuid: "", email: "", full_name: "" }), undefined);
  assert.equal(assignee(null), undefined);
});
