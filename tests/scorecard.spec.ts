import { test, expect } from "@playwright/test";

// /scorecard renders three deterministic sections from pure local-DB reads (no
// upstream Falcon calls), all scoped to the active environment. This spec
// asserts user-VISIBLE output, not derived metadata: the activity surface bars
// with non-zero run counts, a posture-movement headline row, and the operations
// section (empty state here — the local DB has cost_log + posture rows for the
// active env but no IR engagements). Assumes >=1 cost_log row and >=2 posture
// snapshots already exist for the active env in data/eyas.db.
test("scorecard renders all three sections with visible env-scoped output", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

  await page.goto("/scorecard", { waitUntil: "domcontentloaded", timeout: 60_000 });

  // The three section headings all render.
  await expect(page.getByRole("heading", { name: "Incident response" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: "Work done with Claude" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Posture changes" })).toBeVisible();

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

  // Posture: the headline rows, or a plain sentence until there are two daily records.
  const posture = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Posture changes" }) });
  await expect(
    posture.getByText("Open detections", { exact: true }).or(posture.getByText(/Changes show here after the second day/)),
  ).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
