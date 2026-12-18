import { expect, test } from "@playwright/test";
import { api, openApp, recordSpeech } from "./helpers.js";

test("spoken alerts: off by default; once on, new notices are read aloud; off again, nothing is read", async ({ page }) => {
  const said = await recordSpeech(page);
  await openApp(page, "&screen=notifications");
  const toggle = page.getByRole("switch", { name: "Read new alerts aloud" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect.poll(said).toEqual(["New alerts will be read aloud."]);

  // Money arrives on the server; the app checks for notices every 10 seconds.
  await api("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: 5000 });
  await expect.poll(said, { timeout: 20_000 }).toContain("Money received. GH₵50.00 arrived in MTN MoMo.");

  await toggle.click(); // off
  await api("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: 7000 });
  await page.waitForTimeout(12_000);
  expect(await said()).toHaveLength(2);
});

test("with balances hidden, a spoken alert has no amount", async ({ page }) => {
  const said = await recordSpeech(page);
  await openApp(page);
  await page.getByRole("button", { name: /^Hide balance/ }).first().click();
  await page.getByRole("button", { name: /^Notifications/ }).first().click();
  const toggle = page.getByRole("switch", { name: "Read new alerts aloud" });
  if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click();
  await api("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: 3000 });
  await expect.poll(said, { timeout: 20_000 }).toContain("Money received. Money arrived in MTN MoMo.");
  expect((await said()).join(" ")).not.toContain("GH₵30");
});
