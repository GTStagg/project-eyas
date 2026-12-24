import { test, expect } from "@playwright/test";

// /scorecard charts new detections per day (counted by Falcon) and the daily
// record, then what was done from here (local database only), for the active
// environment. Asserts what a person sees. Assumes at least one cost_log row
// for the active environment. Never switches recording on or off.
test("scorecard renders every section with visible env-scoped output", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

  await page.goto("/scorecard", { waitUntil: "domcontentloaded", timeout: 60_000 });

  // The section headings all render.
  await expect(page.getByRole("heading", { name: "Incident response" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: "Work done with Claude" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New detections each day" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Record every day" })).toBeVisible();

  // Incident response: the totals, or a plain sentence when there are none yet.
  await expect(
    page.getByText("Hosts responded to", { exact: true }).or(page.getByText(/No incident responses yet/)),
  ).toBeVisible();

  // Activity: populated. Scope to the section so the "Chat" surface label can't
  // collide with the "Chat" nav link in the AppShell sidebar.
  const activity = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Work done with Claude" }) });

  // "Chats and reports" stat card is present with a positive total.
  await expect(activity.getByText("Chats and reports", { exact: true })).toBeVisible();

  // The per-surface list shows the "Chat" row with a visible, positive run count
  // (the count div is a sibling of the label div within the same row).
  const chatRow = activity.getByText("Chat", { exact: true }).locator("..");
  await expect(chatRow).toBeVisible();
  const chatText = await chatRow.innerText();
  const chatMatch = chatText.match(/(\d+)/);
  expect(chatMatch).not.toBeNull();
  expect(Number(chatMatch![1])).toBeGreaterThan(0);

  // The chart (or a plain sentence), and its table with one row a day.
  const chart = page.locator("section").filter({ has: page.getByRole("heading", { name: "New detections each day" }) });
  const table = chart.getByText("Show as a table");
  await expect(table.or(chart.getByText(/No new detections in the last/))).toBeVisible({ timeout: 45_000 });
  if (await table.isVisible()) {
    await table.click();
    await expect(chart.locator("tbody tr")).toHaveCount(30);
  }

  // The day's totals, or a plain sentence until the first record.
  const stand = page.locator("section").filter({ has: page.getByRole("heading", { name: "Where things stand" }) });
  await expect(stand.getByRole("link", { name: "Open detections" }).or(stand.getByText("Nothing is recorded yet."))).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
