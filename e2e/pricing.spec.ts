/** Decision 11: free during the pilot, counting which areas are used (counts only). */
import { expect, test } from "@playwright/test";
import { API } from "../playwright.config.js";
import { openApp } from "./helpers.js";

async function staffToken(): Promise<string> {
  const post = (path: string, body: unknown) => fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json() as Promise<any>);
  const email = "technical@staff.demo";
  const { demo_code } = await post("/admin/auth/start", { email });
  return (await post("/admin/auth/verify", { email, code: demo_code })).token as string;
}

const insightsUse = async () => {
  const r = await fetch(`${API}/admin/analytics?days=7`, { headers: { Authorization: `Bearer ${await staffToken()}` } });
  const body = (await r.json()) as { featureUse: { areas: Array<{ area: string; uses: number }> } };
  return body.featureUse.areas.find((a) => a.area === "insights")!.uses;
};

test("Profile says the app is free in the pilot, and opening Insights is counted (area only)", async ({ page }) => {
  const before = await insightsUse();
  const sent: unknown[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/usage")) sent.push(r.postDataJSON());
  });
  await openApp(page);
  await expect.poll(() => sent).toContainEqual({ area: "home" });
  await page.getByRole("button", { name: /Where your money went|Insights/ }).first().click();
  await expect.poll(() => sent).toContainEqual({ area: "insights" });
  for (const body of sent) expect(Object.keys(body as object)).toEqual(["area"]);
  await expect.poll(insightsUse).toBeGreaterThan(before);

  await page.goto("/?data=api&lang=en&mode=individual&screen=profile");
  await expect(page.getByTestId("pilot-free")).toHaveText(/Free during the pilot/);
  await page.getByTestId("pilot-free").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/pricing-profile.png" });
});
