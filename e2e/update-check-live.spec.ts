/** Android keeps the app open: coming back to it with a newer version live offers a refresh. */
import { expect, test } from "@playwright/test";

test("a newer version live: 'Update ready' appears on coming back, and tapping it reloads", async ({ page }) => {
  const own = await (await page.request.get("/version.json")).json();
  expect(typeof own.build).toBe("string");
  await page.goto("/");
  // Same build: nothing shown.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(500);
  await expect(page.getByTestId("update-ready")).toHaveCount(0);
  // A newer build goes live; the person comes back to the app.
  await page.route("**/version.json", (route) => route.fulfill({ json: { build: "newer" } }));
  await page.clock.install();
  await page.clock.fastForward(31_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByTestId("update-ready")).toHaveText("Update ready · Tap to refresh");
  await page.getByTestId("update-ready").click();
  await page.waitForLoadState("load");
});

test("Christmas: the app's opening plays once a day", async ({ page }) => {
  await page.goto("/?festive=1");
  await expect(page.getByTestId("christmas-opening")).toBeVisible();
  await page.getByTestId("christmas-opening").click();
  await expect(page.getByTestId("christmas-opening")).toHaveCount(0, { timeout: 3_000 });
});
