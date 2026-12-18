import { expect, test } from "@playwright/test";
import { activeRule, api, ask, clearRules, openApp, ruleNamed } from "./helpers.js";

test.beforeEach(clearRules);

const card = (page: import("@playwright/test").Page) => page.locator("section[aria-label='From the assistant']");

test("pause a rule by voice: nothing changes until the user taps Pause", async ({ page }) => {
  const id = await activeRule("Keep GH₵1,000 in MTN");
  await openApp(page);
  await ask(page, "Pause my MTN rule");
  await expect(page.getByText(/Nothing changes until you tap “Pause”/)).toBeVisible();
  await page.getByRole("button", { name: "Open Smart rules" }).click();
  await expect(card(page).getByText("Pause this rule?")).toBeVisible();
  expect((await ruleNamed(id)).status).toBe("active");
  await card(page).getByRole("button", { name: "Pause", exact: true }).click();
  await expect(card(page).getByText("Keep GH₵1,000 in MTN is paused.")).toBeVisible();
  expect((await ruleNamed(id)).status).toBe("paused");
  await card(page).getByRole("button", { name: "Back to the assistant" }).click();
  await expect(page.getByText("Pause my MTN rule")).toBeVisible();
});

test("turn it back on, and stop every rule", async ({ page }) => {
  const id = await activeRule("Keep GH₵1,000 in MTN");
  await openApp(page, "&screen=automation");
  // Paused by hand on the rules screen first.
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await ruleNamed(id)).status).toBe("paused");
  await page.goto("/?data=api&lang=en&mode=individual");
  await ask(page, "Turn my MTN rule back on");
  await page.getByRole("button", { name: "Open Smart rules" }).click();
  await card(page).getByRole("button", { name: "Turn back on" }).click();
  await expect(card(page).getByText("is back on.")).toBeVisible();
  expect((await ruleNamed(id)).status).toBe("active");

  await page.goto("/?data=api&lang=en&mode=individual");
  await ask(page, "Stop all automatic transfers");
  await page.getByRole("button", { name: "Open Smart rules" }).click();
  await card(page).getByRole("button", { name: "Pause all rules" }).click();
  await expect(card(page).getByText("Every rule is paused.")).toBeVisible();
  expect((await ruleNamed(id)).status).toBe("paused");
});

test("change a rule by voice: the editor opens filled in, nothing saved until Save", async ({ page }) => {
  const id = await activeRule("Keep GH₵1,000 in MTN");
  await openApp(page);
  await ask(page, "Change my MTN rule to keep 500");
  await page.getByRole("button", { name: "Open Smart rules" }).click();
  await card(page).getByRole("button", { name: "Change this rule" }).click();
  await expect(page.getByLabel(/Keep at most/)).toHaveValue("500");
  expect((await ruleNamed(id)).max_balance_minor).toBe(100_000);
});

test("no matching rule: says so", async ({ page }) => {
  await activeRule("Keep GH₵1,000 in MTN");
  await openApp(page);
  await ask(page, "Pause my Telecel rule");
  await page.getByRole("button", { name: "Open Smart rules" }).click();
  await expect(card(page).getByText("No rule using Telecel Cash is running, so there's nothing to pause.")).toBeVisible();
});

test("a rule drafted by voice is never saved or switched on by the assistant", async ({ page }) => {
  await openApp(page);
  await ask(page, "Keep only 1000 cedis in my MTN and move the rest to GCB");
  await expect(page.getByText(/isn't saved or switched on/)).toBeVisible();
  await page.getByRole("button", { name: "Review the rule" }).click();
  await expect(page.getByLabel(/Keep at most/)).toHaveValue("1000");
  const { body } = await api<{ rules: unknown[] }>("GET", "/automation/rules");
  expect(body.rules).toHaveLength(0);
});
