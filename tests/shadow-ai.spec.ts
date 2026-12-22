import { test, expect } from "@playwright/test";

test("/shadow-ai renders panel + populates from fleet egress scan", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

  await page.goto("/shadow-ai", { waitUntil: "domcontentloaded" });

  // Hero copy + panel header are in the DOM immediately (server-rendered).
  await expect(page.getByRole("heading", { name: "AI use", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Hosts using AI services/ })).toBeVisible();

  // Hours selector chips are present.
  await expect(
    page.getByRole("button", { name: "1d", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "7d", exact: true }),
  ).toBeVisible();

  // Wait for the fleet API to settle. It ends as a list of hosts, an
  // empty state, or a permission notice, never a permanent loading state.
  const hostRow = page.getByRole("button", { name: /\d lookups?/ }).first();
  const emptyHint = page.getByText(/No host looked up a known AI service/i);
  const scopePending = page.getByText(/needs the .* permission/i);
  await expect(
    hostRow.or(emptyHint).or(scopePending),
  ).toBeVisible({ timeout: 30000 });

  // Switch the hours selector and verify the panel re-fetches without
  // crashing (catches the most common useEffect dep mistake).
  await page.getByRole("button", { name: "7d", exact: true }).click();
  // Brief pause for refetch state to settle.
  await page.waitForTimeout(1500);

  // Filter dev-mode noise — same pattern as smoke spec. Only flag real
  // errors. Next.js dev HMR sometimes logs a benign 'caret-color' warning.
  const real = consoleErrors.filter(
    (e) =>
      !e.includes("caret-color") &&
      !e.includes("Download the React DevTools"),
  );
  console.log("[probe] console errors:", consoleErrors);
  expect(real, "no real console errors").toEqual([]);
});
