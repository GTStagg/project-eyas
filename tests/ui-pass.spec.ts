import { test, expect } from "@playwright/test";

// The frame around every page (menu, Ask panel) and Today, the first screen.
// What the tenant holds varies, so these check structure, not numbers.

test.describe("Menu, Ask and Today", () => {
  test("the menu names every group, opens them and marks the current page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/hosts", { waitUntil: "domcontentloaded", timeout: 60_000 });
    const rail = page.getByRole("complementary", { name: "Primary navigation" });
    for (const g of ["Respond", "Look up", "Threats", "Protection", "Reports", "Settings"]) {
      await expect(rail.getByRole("button", { name: g, exact: true })).toBeVisible();
    }
    await expect(rail.getByRole("link", { name: "Hosts", exact: true })).toHaveAttribute("aria-current", "page");

    const reports = rail.getByRole("button", { name: "Reports", exact: true });
    await expect(async () => {
      if ((await reports.getAttribute("aria-expanded")) !== "true") await reports.click();
      await expect(rail.getByRole("link", { name: "Cost", exact: true })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await rail.getByRole("link", { name: "Cost", exact: true }).click();
    await expect(page).toHaveURL(/\/cost$/, { timeout: 30_000 });
    await expect(rail.getByRole("link", { name: "Cost", exact: true })).toHaveAttribute("aria-current", "page");
  });

  test("the menu collapses to icons and stays that way", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/cost", { waitUntil: "domcontentloaded", timeout: 60_000 });
    const expand = page.getByRole("button", { name: "Expand menu" });
    await expect(async () => {
      await page.getByRole("button", { name: "Collapse menu" }).click({ timeout: 1000 });
      await expect(expand).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(expand).toBeVisible();
    await expect(page.getByRole("link", { name: "Today", exact: true }).first()).toBeVisible();
  });

  test("/home opens Today, which answers what to look at", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/home", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();

    const main = page.getByRole("main");
    const needsLook = main.getByRole("heading", { name: /Needs a look/ });
    await expect(needsLook.or(main.getByText("You're all caught up."))).toBeVisible({ timeout: 45_000 });
    if (await needsLook.isVisible()) {
      const details = page.getByRole("complementary", { name: "Details" });
      await expect(details.getByText("What was detected")).toBeVisible();
      // A row that already has an investigation links to it instead.
      const investigate = details.getByRole("button", { name: "Investigate", exact: true });
      const existing = details.getByRole("link", { name: /^(Review and decide|Open investigation|See the record)$/ });
      await expect(investigate.or(existing).first()).toBeVisible();
      await expect(details.getByRole("link", { name: "Host report" }).or(details.getByText("Account involved")).first()).toBeVisible();
    }
  });

  test("global: TopBar Ask button opens the chat dock on any page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/queue", { waitUntil: "domcontentloaded", timeout: 60_000 });
    // The Ask button lives in the TopBar → present on a non-dashboard page.
    // Retry the click so a pre-hydration click (SSR button not yet interactive)
    // doesn't flake the open.
    const dialog = page.getByRole("dialog");
    await expect(async () => {
      await page.getByRole("button", { name: "Ask the agent" }).click();
      await expect(dialog).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await expect(dialog.getByPlaceholder("Ask the agent…")).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Open full chat/i })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("the Ask panel uses an isolated session", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/inbox", { waitUntil: "domcontentloaded", timeout: 60_000 });
    const dialog = page.getByRole("dialog");
    await expect(async () => {
      await page.getByRole("button", { name: "Ask the agent" }).click();
      await expect(dialog).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await expect(dialog.getByPlaceholder("Ask the agent…")).toBeVisible();
    await expect(dialog.getByRole("link", { name: /Open full chat/i })).toBeVisible();
    // Opening the panel must not touch the MAIN chat session key.
    const mainKey = await page.evaluate(() => window.localStorage.getItem("falcon-mcp-console.sessionId"));
    // Type + send a lightweight prompt; a distinct panel session key is written.
    await dialog.getByPlaceholder("Ask the agent…").fill("Say hello in one word.");
    await dialog.getByRole("button", { name: /^Send$/ }).click();
    // The user bubble appears immediately (send wired up).
    await expect(dialog.getByText("Say hello in one word.")).toBeVisible();
    // Round-trip completes when the composer leaves the busy (Stop) state.
    await expect(dialog.getByRole("button", { name: /^Send$/ })).toBeVisible({ timeout: 60_000 });
    const panelKey = await page.evaluate(() => window.localStorage.getItem("eyas.control-chat.sessionId"));
    expect(panelKey).toBeTruthy();
    const mainKeyAfter = await page.evaluate(() => window.localStorage.getItem("falcon-mcp-console.sessionId"));
    expect(mainKeyAfter).toBe(mainKey); // main chat session untouched
  });

  test("a phone gets the menu as a drawer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/inbox", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await expect(page.getByRole("complementary", { name: "Primary navigation" })).toBeHidden();
    const detections = page
      .getByRole("complementary", { name: "Navigation menu" })
      .getByRole("link", { name: "Detections", exact: true });
    await expect(async () => {
      await page.getByRole("button", { name: "Open menu" }).click({ timeout: 1000 });
      await expect(detections).toBeInViewport({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  });

  test("/ still renders the bare chat terminal", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 60_000 });
    // Chat empty-state marker (mono `$ agent --ready` cap per CLAUDE.md).
    await expect(page.getByText(/agent --ready/i)).toBeVisible({ timeout: 20_000 });
  });

  test("dashboard hand-off lands on a humanized PendingActionCard", async ({ page }) => {
    // The prevention-gap card builds this exact primer; verify the card the
    // operator lands on humanizes it (matcher wired end-to-end).
    const primer =
      "Review the 3 detect-only prevention policies and recommend which should move to blocking.";
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/?primer=${encodeURIComponent(primer)}`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    await expect(
      page.getByText("Review 3 detect-only prevention policies"),
    ).toBeVisible({ timeout: 20_000 });
    // Raw tool/impl jargon must stay behind the disclosure, not in the summary.
    await expect(page.getByText("prevention-policies").first()).toHaveCount(0);
  });
});
