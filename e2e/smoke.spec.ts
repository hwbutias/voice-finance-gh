import { expect, test } from "@playwright/test";
import { openApp } from "./helpers.js";

test("Twi and dark mode: home, rules and notifications open without errors", async ({ page }) => {
  await openApp(page);
  await page.goto("/?data=api&lang=tw&mode=individual&theme=dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("button", { name: /Kyerɛw/ }).first()).toBeVisible();
  for (const screen of ["automation", "notifications", "activity", "profile"]) {
    await page.goto(`/?data=api&lang=tw&mode=individual&theme=dark&screen=${screen}`);
    await expect(page.locator("#app-frame")).not.toBeEmpty();
  }
});

test("the in-browser demo works without any server", async ({ page }) => {
  await openApp(page);
  await page.goto("/?data=local&lang=en&mode=individual");
  await expect(page.getByText("Total accessible balance")).toBeVisible();
  await expect(page.getByText("Demo Mode").first()).toBeVisible();
});
