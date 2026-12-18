import { expect, type Page } from "@playwright/test";
import { API, DEV_TOKEN } from "../playwright.config.js";

/** The dev API as the demo user (to set things up or check what was saved). */
export async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${DEV_TOKEN}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as T };
}

type Rule = { id: string; name: string; status: string; max_balance_minor?: number };

/** Remove every rule, so each test starts from none (rules on the same accounts would clash). */
export async function clearRules(): Promise<void> {
  const { body } = await api<{ rules: Rule[] }>("GET", "/automation/rules");
  for (const rule of body.rules ?? []) await api("DELETE", `/automation/rules/${rule.id}`);
}

/** A running rule: keep at most `keepCedis` in MTN MoMo, move the rest to GCB Savings. */
export async function activeRule(name: string, keepCedis = 1000): Promise<string> {
  const created = await api<{ rules: Rule[] }>("POST", "/automation/rules", {
    name,
    source_account_id: "mtn-momo-main",
    destination_account_id: "gcb-savings",
    max_balance_minor: keepCedis * 100,
    daily_limit_minor: 500_000,
  });
  const id = created.body.rules.find((r) => r.name === name)!.id;
  const on = await api("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() });
  expect(on.status).toBe(200);
  return id;
}

export async function ruleNamed(id: string): Promise<Rule> {
  const { body } = await api<{ rules: Rule[] }>("GET", "/automation/rules");
  return body.rules.find((r) => r.id === id)!;
}

/**
 * Open the app on the dev API as the onboarded demo user (onboarding has its own test).
 * Page errors fail the test.
 */
export async function openApp(page: Page, query = ""): Promise<void> {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "onboarding",
      JSON.stringify({ phone: "+233244123456", language: "en", mode: "individual", agreedAt: "2026-12-16T00:00:00Z", contactsAllowed: true, microphoneAllowed: true }),
    );
  });
  await page.goto(`/?data=api&lang=en&mode=individual${query}`);
  await expect(page.getByText("connected", { exact: false }).first()).toBeVisible();
}

/** Type a request to the assistant (the free keyword rules on the test API). */
export async function ask(page: Page, said: string): Promise<void> {
  await page.getByRole("button", { name: /Type a request/ }).first().click();
  await page.locator("#assistant-text").fill(said);
  await page.keyboard.press("Enter");
}

/** Headless browsers have no voices: record what the app asks the phone to say (English voice only). */
export async function recordSpeech(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { __said: string[] }).__said = said;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak: (u: { text: string }) => said.push(u.text), cancel() {}, getVoices: () => [{ lang: "en-GB", name: "Test English" }], addEventListener() {}, removeEventListener() {} },
    });
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      lang = "";
      voice: unknown = null;
      rate = 1;
      constructor(readonly text: string) {}
    };
  });
  return () => page.evaluate(() => (window as unknown as { __said: string[] }).__said.slice());
}
