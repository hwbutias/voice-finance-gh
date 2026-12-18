import { expect, test } from "@playwright/test";
import { api, ask, openApp } from "./helpers.js";

test("a typed payment: choose the account, confirm, approve on the provider, saved as successful", async ({ page }) => {
  await openApp(page);
  await ask(page, "Send 20 cedis to 0558800487");
  // No account named: the app compares what each account's provider quotes.
  await expect(page.getByText(/Which account should I send GH₵20\.00 from\?/)).toBeVisible();
  await page.getByRole("button", { name: /^Telecel Cash/ }).click();
  await expect(page.getByRole("button", { name: "Confirm and authorise" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm and authorise" }).click();
  await expect(page.getByText(/Approve the payment on the Telecel Cash prompt/)).toBeVisible();
  // The simulated provider's own prompt (a real one is on the user's phone).
  await page.getByRole("button", { name: "Simulate approval" }).click();
  await expect(page.getByText("Payment successful")).toBeVisible();

  const { body } = await api<{ transactions: Array<{ amount_minor: number; status: string }> }>("GET", "/transactions");
  expect(body.transactions.some((t) => t.amount_minor === 2000 && t.status === "successful")).toBe(true);
});

test("cancelling before approval moves nothing", async ({ page }) => {
  await openApp(page);
  await ask(page, "Send 15 cedis to 0558800487 from Telecel");
  await expect(page.getByRole("button", { name: "Confirm and authorise" })).toBeVisible();
  await page.getByRole("button", { name: /^Cancel$/ }).first().click();
  const { body } = await api<{ transactions: Array<{ amount_minor: number; status: string }> }>("GET", "/transactions");
  expect(body.transactions.filter((t) => t.amount_minor === 1500 && t.status === "successful")).toHaveLength(0);
});

test("a declined approval is reported and nothing is paid", async ({ page }) => {
  await openApp(page);
  await ask(page, "Send 12 cedis to 0558800487 from Telecel");
  await page.getByRole("button", { name: "Confirm and authorise" }).click();
  await page.getByRole("button", { name: "Simulate decline" }).click();
  await expect(page.getByText(/declined|not approved/i).first()).toBeVisible();
  const { body } = await api<{ transactions: Array<{ amount_minor: number; status: string }> }>("GET", "/transactions");
  expect(body.transactions.filter((t) => t.amount_minor === 1200 && t.status === "successful")).toHaveLength(0);
});
