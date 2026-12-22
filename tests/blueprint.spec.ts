import { test, expect } from "@playwright/test";

// /blueprint is the build-guide Reference surface: an advisor that streams
// a "build-your-own agentic SOC" decision document from Claude, grounded in this
// repo's own architecture, with an "Authoritative sources" panel linking out to
// developer.crowdstrike.com. It has NO Falcon dependency (pure LLM synthesis) —
// so this spec does not assume a configured tenant. It asserts user-VISIBLE
// output: the hero, the seed chips, the sources panel, the sidebar entry, and a
// real streamed response.

function filterDevModeNoise(err: string): boolean {
  return !/caret-color/i.test(err);
}

test("blueprint renders and streams a build-analysis decision document", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

  await page.goto("/blueprint", { waitUntil: "domcontentloaded", timeout: 60_000 });

  // (1) Hero — labeled as a reference build guide.
  await expect(
    page.getByRole("heading", { name: "Blueprint" }),
  ).toBeVisible({ timeout: 30_000 });

  // (2) Seed blueprints render (empty state), and the authoritative-sources
  // panel renders the outbound dev-portal links.
  await expect(page.getByRole("button", { name: "Approval-gating writes" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tool server vs. your own tools — where does custom code go?" }),
  ).toBeVisible();

  const toolServerLink = page.getByRole("link", { name: /eyas-mcp/ });
  await expect(toolServerLink).toBeVisible();
  await expect(toolServerLink).toHaveAttribute("href", "https://github.com/GTStagg/eyas-mcp");
  // All eight sources link out to developer.crowdstrike.com or a source repo.
  const sourceLinks = page.locator(
    'a[href^="https://developer.crowdstrike.com"], a[href^="https://github.com/CrowdStrike"], a[href^="https://github.com/GTStagg"]',
  );
  expect(await sourceLinks.count()).toBeGreaterThanOrEqual(8);

  // (3) The menu shows Blueprint under Settings.
  const sidebar = page.getByRole("complementary", { name: "Primary navigation" });
  await expect(sidebar.getByRole("link", { name: "Blueprint" })).toBeVisible();

  // (4) Clicking a seed starts a real Claude stream: streamed
  // markdown paints into the output panel.
  await page.getByRole("button", { name: "Approval-gating writes" }).click();

  const output = page.locator(".markdown").first();
  await expect(output).toBeVisible({ timeout: 45_000 });
  await expect
    .poll(async () => (await output.innerText()).trim().length, { timeout: 45_000 })
    .toBeGreaterThan(80);

  expect(consoleErrors.filter(filterDevModeNoise)).toEqual([]);
});
