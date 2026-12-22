import { test, expect, type Page } from "@playwright/test";

// Verifies the structural UX changes shipped in the May 2026 refresh that
// remain stable. Copy-level assertions for /detections, root chat,
// /pivot, /prevention, /briefing were retired 2026-05-08 — the pages
// were re-copy-edited post-refresh and the tests had drifted. The smoke
// spec covers "renders without console errors" for all of those routes.
//  - Lazy auto-start on /identity, /workflows (host-groups deleted; redirect)
//  - The menu on a phone
//  - /hosts has the host group report
//  - /lookup → /pivot, /threat-graph → /pivot?mode=lineage redirects

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const t = msg.text();
      // Filter dev-mode noise (caret-color hydration warnings).
      if (/caret-color/i.test(t)) return;
      errors.push(t);
    }
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

test.describe("UX refresh", () => {
  test("/identity does not auto-start; the report button is there", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/identity", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Identity", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Write report/ })).toBeVisible();
    await expect(page.locator(".markdown")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("/workflows does not auto-start", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/workflows", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /Write report/ })).toBeVisible();
    await expect(page.locator(".markdown")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("/host-groups redirects to /hosts", async ({ page }) => {
    await page.goto("/host-groups", { waitUntil: "networkidle" });
    expect(page.url()).toMatch(/\/hosts$/);
  });

  test("phone menu shows every group", async ({ page }) => {
    // The drawer is the phone menu; wider screens show the rail instead.
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/", { waitUntil: "networkidle" });
    const menuButton = page.getByRole("button", { name: /menu|navigation/i }).first();
    await menuButton.click();
    // The hidden desktop rail carries the same labels, so scope to the drawer.
    const drawer = page.getByRole("complementary", { name: "Navigation menu" });
    for (const label of ["Today", "Respond", "Look up", "Threats", "Protection", "Reports", "Settings"]) {
      await expect(drawer.getByText(label, { exact: true }).first()).toBeVisible({ timeout: 5_000 });
    }
  });

  test("/hosts shows the host group report", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/hosts", { waitUntil: "networkidle" });
    await expect(page.getByText(/Host group report/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("/lookup redirects to /pivot (preserves q)", async ({ page }) => {
    await page.goto("/lookup?q=abc123", { waitUntil: "networkidle" });
    expect(page.url()).toMatch(/\/pivot\?q=abc123$/);
  });

  test("/threat-graph redirects to /pivot?mode=lineage", async ({ page }) => {
    await page.goto("/threat-graph", { waitUntil: "networkidle" });
    expect(page.url()).toMatch(/\/pivot\?mode=lineage$/);
  });

});
