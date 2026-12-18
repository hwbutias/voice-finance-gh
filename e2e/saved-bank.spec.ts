/** REC-07 (runs after payment.spec.ts: it adds a payment to the shared test database): save a bank account after paying it, then pay it again by nickname. */
import { expect, test } from "@playwright/test";
import { ask, openApp } from "./helpers.js";

test("pay a GCB account, save it as 'Rent', see it in Recipients, then pay 'my rent'", async ({ page }) => {
  await openApp(page);
  await ask(page, "Send 25 cedis to GCB account 1021300040506 from Telecel");
  await expect(page.getByText("Kwame Boateng").first()).toBeVisible();
  await page.getByRole("button", { name: "Confirm and authorise" }).click();
  await page.getByRole("button", { name: "Simulate approval" }).click();
  await expect(page.getByText("Payment successful")).toBeVisible();
  await expect(page.getByText("Save Kwame Boateng for next time?")).toBeVisible();
  await expect(page.getByText("GCB Bank ••• 0506")).toBeVisible();
  await page.locator("#save-nickname").fill("Rent");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Kwame Boateng saved/)).toBeVisible();

  await page.goto("/?data=api&lang=en&mode=individual&screen=recipients");
  await expect(page.getByRole("heading", { name: "Bank accounts" })).toBeVisible();
  const row = page.getByRole("listitem", { name: "Rent" });
  await expect(row).toContainText("Kwame Boateng · GCB Bank ••• 0506");
  await expect(page.locator("body")).not.toContainText("1021300040506"); // only the last 4 digits
  await page.screenshot({ path: "test-results/bank-recipient-saved.png" });

  await page.goto("/?data=api&lang=en&mode=individual");
  await ask(page, "Send 30 cedis to my rent from Telecel");
  await expect(page.getByRole("button", { name: "Confirm and authorise" })).toBeVisible();
  await expect(page.getByText("Kwame Boateng").first()).toBeVisible();
  await expect(page.getByText("GCB Bank").first()).toBeVisible();
  // Nothing more is paid (the browser tests share one database, and payment counts feed the risk checks).
  await page.getByRole("button", { name: /^Cancel$/ }).first().click();
});
