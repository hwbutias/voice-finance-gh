import { expect, test } from "@playwright/test";
import { SITE_PASSWORD } from "../playwright.config.js";

test("the hosted site: nothing opens without the site password", async ({ page, request }) => {
  const api = await request.get("/api/accounts");
  expect(api.status()).toBe(401);
  expect(await api.json()).toMatchObject({ error: "site_locked" });
  await page.goto("/");
  await expect(page.getByText("Enter the password you were given.")).toBeVisible();
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("alert")).toHaveText("That password isn't right.");
});

test("the hosted site: password, then sign-up with the on-screen code, to the home screen", async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  await page.getByLabel("Password").fill(SITE_PASSWORD);
  await page.getByRole("button", { name: "Open" }).click();

  // The app starts on the server (built with VITE_DEFAULT_DATA=api) and asks this phone to sign in.
  await expect(page.getByText("Test server").first()).toBeAttached();
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // English
  await page.locator("input[type=tel]").fill("0244123456");
  await page.getByRole("button", { name: "Send code" }).click();
  const shown = await page.getByText(/Your code is \d{6}/).textContent();
  await page.locator("#app-frame input:visible").first().fill(/(\d{6})/.exec(shown ?? "")![1]!);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("radio", { name: /^Personal/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#app-frame input[type=checkbox]").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "Open the app" }).click();

  await expect(page.getByText("Total accessible balance")).toBeVisible();
  await expect(page.getByText("GH₵4,850.00")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("session"))).toBeTruthy();
});
