import { test, expect } from "@playwright/test";

test("Detections shows the most urgent work first, with hand-off buttons", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("caret-color")) errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto("/queue", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Detections", exact: true })).toBeVisible();

  // The first load can take 15 seconds or more on a fresh server.
  await expect(page.getByRole("heading", { name: /Work these first/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Next up/ })).toBeVisible();

  const main = page.getByRole("main");
  expect(await main.getByRole("button", { name: /^Triage/ }).count()).toBeGreaterThan(0);
  await expect(main.getByRole("button", { name: "Write summary" })).toBeVisible();

  // The other view is one click away.
  await main.getByRole("link", { name: "Newest" }).click();
  await expect(page).toHaveURL(/\/detections$/, { timeout: 30_000 });
  expect(errors).toEqual([]);
});
