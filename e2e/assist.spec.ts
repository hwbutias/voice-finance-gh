/** The pop-up assistant (Android: hold the power button): assist.html. */
import { expect, test, type Page } from "@playwright/test";

/** A stand-in microphone that "hears" each sentence in turn. */
async function hearing(page: Page, sentences: string[]): Promise<void> {
  await page.addInitScript((said) => {
    localStorage.setItem("voiceConsent", "2026-12-22T00:00:00Z");
    let i = 0;
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        const text = said[i++] ?? "";
        setTimeout(() => {
          const alt = { transcript: text, confidence: 0.9 };
          const result = Object.assign([alt], { isFinal: true });
          if (text) this.onresult?.({ results: [result] });
          this.onend?.();
        }, 50);
      }
      abort() {}
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
  }, sentences);
}

test("listens as soon as it opens; money goes on to the full app", async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await hearing(page, ["Send 20 cedis to 024 412 3456"]);
  await page.goto("/assist.html");
  await expect(page.getByText("“Send 20 cedis to 024 412 3456”")).toBeVisible();
  await expect(page.getByText("GH₵20.00 to 0244123456")).toBeVisible();
  await expect(page.getByText("I didn't hear anything")).toHaveCount(0);
  await page.screenshot({ path: "test-results/assist-handoff.png" });
  await page.getByRole("button", { name: "Continue in the app" }).click();
  await expect(page).toHaveURL(/\/\?ask=Send%2020%20cedis/);
});

test("a question is answered in the pop-up", async ({ page }) => {
  await hearing(page, ["What is the capital of Ghana?"]);
  await page.goto("/assist.html");
  await expect(page.getByText("“What is the capital of Ghana?”")).toBeVisible();
  // The test server has no AI: the pop-up says so plainly instead of going quiet.
  await expect(page.getByText(/can't answer that right now|Accra/)).toBeVisible();
  await page.screenshot({ path: "test-results/assist-answer.png" });
});

test("hands-free: after answering, it listens again by itself (no tap)", async ({ page }) => {
  await hearing(page, ["What is the capital of Ghana?", "Send 20 cedis to 024 412 3456"]);
  await page.goto("/assist.html");
  // The question is answered, then the next request is heard with no tap on the mic.
  await expect(page.getByText("GH₵20.00 to 0244123456")).toBeVisible({ timeout: 15_000 });
});

test("Christmas: the opening plays first (star, 'Christ is born'), then the pop-up listens", async ({ page }) => {
  await hearing(page, ["What is the capital of Ghana?"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assist.html?festive=1");
  const opening = page.getByTestId("christmas-opening");
  await expect(opening).toBeVisible();
  await expect(opening.getByText("Christ is born")).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: "test-results/christmas-opening.png" });
  // The mic waits for it: nothing heard while it plays.
  await expect(page.getByText("“What is the capital of Ghana?”")).toHaveCount(0);
  // It lasts as long as the carol; a tap goes straight to talking.
  await expect(opening.getByText("Tap to talk now")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(opening).toBeVisible();
  // Count the pop-up closing (the Android app closes it then).
  await page.evaluate(() => {
    const w = window as unknown as { __closed: number };
    w.__closed = 0;
    window.addEventListener("vf-assist-close", () => w.__closed++);
  });
  await opening.getByText("Tap to talk now").click();
  await expect(opening).toHaveCount(0, { timeout: 3_000 });
  // The tap opens the mic; it must not also close the pop-up.
  expect(await page.evaluate(() => (window as unknown as { __closed: number }).__closed)).toBe(0);
  await expect(page.getByText("“What is the capital of Ghana?”")).toBeVisible();
  await expect(page.getByTestId("glow")).toBeVisible();
  await page.screenshot({ path: "test-results/popup-lux-answer.png" });
});

test("the pop-up's new look while listening", async ({ page }) => {
  await hearing(page, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    // A microphone that keeps listening, to see the listening state.
    (window as unknown as Record<string, unknown>).SpeechRecognition = class {
      lang = ""; interimResults = false; continuous = false; maxAlternatives = 1;
      onresult = null; onerror = null; onend = null;
      start() {}
      abort() {}
      stop() {}
    };
  });
  await page.goto("/assist.html");
  await expect(page.getByText("How can I")).toBeVisible();
  await page.screenshot({ path: "test-results/popup-lux-listening.png" });
});

test("the pop-up switches between English and Twi, and the app keeps the choice", async ({ page }) => {
  await hearing(page, []);
  await page.goto("/assist.html");
  await expect(page.getByTestId("popup-lang-en")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("popup-lang-tw").click();
  await expect(page.getByTestId("popup-lang-tw")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("lang"))).toBe("tw");
  await expect(page.getByText("Meretie").or(page.getByText("Mia mic no na kasa")).first()).toBeVisible();
});

test("switching language while it listens: it listens again in the new one and hears you", async ({ page }) => {
  // A phone recogniser that lets go of the mic slowly after being stopped (like Android's).
  await page.addInitScript(() => {
    localStorage.setItem("voiceConsent", "2026-12-22T00:00:00Z");
    let n = 0;
    let busy = false;
    class SlowRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      first = n++ === 0;
      start() {
        // Android refuses a second listen while the first still holds the mic.
        if (busy) {
          setTimeout(() => {
            this.onerror?.({ error: "network" });
            this.onend?.();
          }, 20);
          return;
        }
        busy = true;
        if (this.first) return; // waits for words that never come, until stopped
        setTimeout(() => {
          busy = false;
          this.onresult?.({ results: [Object.assign([{ transcript: "hello there", confidence: 0.9 }], { isFinal: true })] });
          this.onend?.();
        }, 300);
      }
      abort() {
        setTimeout(() => {
          busy = false;
          this.onerror?.({ error: "aborted" });
          this.onend?.();
        }, 700);
      }
      stop() {
        this.abort();
      }
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = SlowRecognition;
  });
  // Twi speech off on this server, so both languages use the stand-in recogniser above.
  await page.route("**/speech/status", (r) => r.fulfill({ json: { twi: false, twiVoice: false, englishVoice: false } }));
  await page.goto("/assist.html");
  await expect(page.getByTestId("popup-lang-en")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Listening")).toBeVisible(); // listening in English
  await page.getByTestId("popup-lang-tw").click();
  // The old listening's late "stopped" must not switch the new one off.
  await expect(page.getByText("hello there").first()).toBeVisible({ timeout: 5000 });
});

test("Twi while the server is still waking up: it says it's connecting and never uses the phone's English recogniser", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("voiceConsent", "2026-12-22T00:00:00Z");
    localStorage.setItem("lang", "tw");
    const w = window as unknown as Record<string, unknown>;
    w.__englishStarts = 0;
    class CountingRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        (w.__englishStarts as number)++;
      }
      abort() {}
      stop() {}
    }
    w.SpeechRecognition = CountingRecognition;
  });
  // The free server is asleep: /speech/status doesn't answer yet.
  await page.route("**/speech/status", (r) => r.fulfill({ status: 503, json: { error: "waking" } }));
  await page.goto("/assist.html");
  await expect(page.getByTestId("popup-lang-tw")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Merekɔ Twi tie no mu")).toBeVisible({ timeout: 8000 });
  expect(await page.evaluate(() => (window as unknown as { __englishStarts: number }).__englishStarts)).toBe(0);
});
