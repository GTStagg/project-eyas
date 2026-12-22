import { test, expect } from "@playwright/test";

// The per-host cap keeps one very vulnerable host from filling the list.
const URL = "/vulnerabilities?mode=critical&view=patch&filter=criticalHigh,hasFix";

test("the by-patch view covers many hosts", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/caret-color/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("heading", { name: "Vulnerabilities", exact: true })).toBeVisible();

  // The three totals come from counted searches, so each is a number.
  for (const label of ["Being exploited", "Critical or high risk", "Open in total"]) {
    const tile = page.getByRole("main").getByRole("link", { name: new RegExp(label) });
    await expect(tile).toBeVisible({ timeout: 90_000 });
    await expect(tile).toContainText(/\d/);
  }

  const summary = page.getByText(/^Showing [\d,]+ on [\d,]+ hosts?, the worst 5 per host/);
  await expect(summary).toBeVisible();
  const hosts = Number((await summary.innerText()).match(/on ([\d,]+) hosts?/)![1].replace(/,/g, ""));
  expect(hosts).toBeGreaterThan(2);

  // Both views have rows, not just a summary that says so.
  for (const view of ["By patch", "By host"]) {
    const tab = page.getByRole("button", { name: new RegExp(`${view} \\(\\d+\\)`) });
    expect(Number((await tab.innerText()).match(/\((\d+)\)/)![1]), view).toBeGreaterThan(0);
  }
  expect(await page.locator("table tbody tr").count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("the cap can be turned off", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(`${URL}&cap=0`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  const summary = page.getByText(/^Showing [\d,]+ on [\d,]+ hosts?\./);
  await expect(summary).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/lower-risk rows are left out/)).toHaveCount(0);
});

test("the exploited tile opens a list of only those", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 90_000 });
  const tile = page.getByRole("main").getByRole("link", { name: /Being exploited/ });
  await expect(tile).toBeVisible({ timeout: 90_000 });
  const total = (await tile.innerText()).match(/[\d,]+/)![0];
  test.skip(total === "0", "Nothing here is known to be exploited.");
  await tile.click();
  await expect(page).toHaveURL(/mode=exploited/, { timeout: 90_000 });
  await expect(page.getByText(/^Showing [1-9][\d,]* on [1-9][\d,]* hosts?/)).toBeVisible({ timeout: 90_000 });
  const tab = page.getByRole("button", { name: /By patch \(\d+\)/ });
  expect(Number((await tab.innerText()).match(/\((\d+)\)/)![1])).toBeGreaterThan(0);
});
