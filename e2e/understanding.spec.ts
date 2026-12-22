/** Decision 5: the free keyword rules, improved (cancel, wrong transfers, Twi amounts). */
import { expect, test } from "@playwright/test";
import { ask, openApp } from "./helpers.js";

test("wrong transfer: explains who can recover it and offers Safety", async ({ page }) => {
  await openApp(page);
  await ask(page, "I sent money to the wrong number");
  await expect(page.getByText(/only your network or bank can try to recover it/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Open Safety/ })).toBeVisible();
  await page.screenshot({ path: "test-results/understanding-dispute.png" });
});

test("a Twi amount in words is understood", async ({ page }) => {
  await openApp(page);
  await ask(page, "Fa cedis aduonum kɔma 024 412 3456");
  // Asked in Twi, answered in Twi.
  await expect(page.getByText("Akawnt bɛn mu na memfi mfa GH₵50.00?")).toBeVisible();
  await page.screenshot({ path: "test-results/understanding-twi-amount.png" });
});

test("'cancel' on its own: nothing is sent", async ({ page }) => {
  await openApp(page);
  await ask(page, "cancel");
  await expect(page.getByText("Cancelled. Nothing was sent.").last()).toBeVisible();
});
