/**
 * Real mode in the browser: the real-mode app (VITE_LIVE=1) on the real-mode API (e2e/live-server.mjs).
 * Only the SMS service and one provider are test stand-ins; the test reads the SMS and answers the
 * provider's "approve on your phone" prompts, as the person would on their own phone.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { LIVE_SITE } from "../playwright.config.js";

// Most tests are a returning MTN user: the network was chosen before. The "which network?" test clears it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("askNetwork")) localStorage.setItem("momoNetwork", "mtn");
  });
});

const PHONE = "0244001250";
/** Invited too, but never links a wallet: sending goes through the person's own MTN menu. */
const NO_WALLET_PHONE = "0208000111";
/** A third invited number, so no number goes over the 10 sign-in codes a day (src/server/auth.ts). */
const THIRD_PHONE = "0244001260";
/** A fourth invited number, for the wallet's harder cases (each number gets 10 sign-in codes a day). */
const FOURTH_PHONE = "0244001270";
/** Budgets, susu and bill reminders. */
const FIFTH_PHONE = "0244001280";
/** Statement download (its payment would change the budget test's totals). */
const SIXTH_PHONE = "0244001290";

async function smsCode(phone = PHONE): Promise<string> {
  const r = (await (await fetch(`${LIVE_SITE}/__test/sms?to=${encodeURIComponent("+233" + phone.slice(1))}`)).json()) as { text: string | null };
  expect(r.text).toMatch(/^Your Voice Finance code is \d{6}\./);
  return /(\d{6})/.exec(r.text!)![1]!;
}

const answerPrompt = async (what: "payment") => expect((await fetch(`${LIVE_SITE}/__test/approve-${what}`, { method: "POST" })).status).toBe(200);

async function noDemoAnywhere(page: Page) {
  await expect(page.locator("body")).not.toContainText(/demo|simulat|prototype/i);
}

test("real mode: invite-only SMS sign-in, connect a real account, pay with approval on the phone, no demo anywhere", async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  // The browser tab names the app, never "Prototype" or "Demo".
  await expect(page).toHaveTitle("Voice Finance");
  // Night first (the glowing Indigo and Mint look) unless the person picks light in Profile.
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  // No site password, no prototype controls, no data-source switch.
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await expect(page.getByLabel("Data source")).toHaveCount(0);
  await noDemoAnywhere(page);

  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // English
  // A number that isn't invited is refused (and gets no SMS).
  await page.locator("input[type=tel]").fill("0201234567");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText("This number isn't on the invite list yet. Ask the team to add it.")).toBeVisible();

  await page.locator("input[type=tel]").fill(PHONE);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText("We sent a 6-digit code to 024 400 1250.")).toBeVisible();
  // The code is never on the screen: it came by SMS.
  await expect(page.getByText(/Your code is/)).toHaveCount(0);
  await page.locator("#app-frame input:visible").first().fill(await smsCode());
  await page.getByRole("button", { name: "Verify" }).click();
  // Personal only in the real app: the step asks for a name (optional) and has no mode choice.
  await expect(page.locator("#onboarding-name")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Business/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#app-frame input[type=checkbox]").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "Open the app" }).click();

  // The chat is home: a greeting, and suggestions that only offer what works.
  await expect(page.getByText("How can I help you today?")).toBeVisible();
  await page.getByRole("button", { name: "What can you do?" }).click();
  await expect(page.getByText(/open your MTN MoMo menu \(\*170#\)/).last()).toBeVisible();
  // No wallet linked yet: the person's own MTN menu, never a made-up balance.
  await page.getByRole("button", { name: "Show my balance" }).first().click();
  await expect(page.getByText(/Your balance is in your MTN MoMo menu/).last()).toBeVisible();
  await page.getByRole("button", { name: "Check my airtime" }).first().click();
  await expect(page.getByRole("link", { name: "Open *124#" })).toHaveAttribute("href", "tel:*124%23");
  // Sending before a wallet is linked: first a confirm (nothing is dialled before a yes) ...
  await page.locator("#assistant-text").fill("Send 5 cedis to 0558800487 for transport");
  await page.keyboard.press("Enter");
  const confirm = page.getByTestId("ussd-confirm");
  await expect(confirm).toContainText("055 880 0487");
  await expect(confirm).toContainText("GH₵5.00");
  await expect(confirm).toContainText("Transport");
  await expect(confirm).toContainText("I'll stop at the PIN for you.");
  await expect(page.getByTestId("ussd-card")).toHaveCount(0);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Cancelled. Nothing was sent.").last()).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByTestId("ussd-card")).toHaveCount(0);
  // ... then a yes (typed or spoken) opens *170# with what to type; the PIN goes into MTN's screen.
  await page.locator("#assistant-text").fill("Send 5 cedis to 0558800487 for transport");
  await page.keyboard.press("Enter");
  await expect(confirm).toBeVisible();
  await page.locator("#assistant-text").fill("yes");
  await page.keyboard.press("Enter");
  await expect(confirm).toHaveCount(0);
  const card = page.getByTestId("ussd-card");
  await expect(card).toContainText("055 880 0487");
  await expect(card).toContainText("GH₵5.00");
  await expect(card).toContainText("Transport");
  await expect(card.getByRole("link", { name: "Open *170#" })).toHaveAttribute("href", "tel:*170%23");
  await expect(card).toContainText("Your PIN only goes into MTN's screen.");
  await noDemoAnywhere(page);

  // Money: Live, nothing made up, and only what works in real mode.
  await page.getByRole("button", { name: "Money", exact: true }).click();
  await expect(page.getByTestId("live-badge")).toHaveText("Live");
  await expect(page.getByText("GH₵0.00")).toBeVisible();
  await expect(page.getByText("No wallet linked yet. Link your MoMo wallet for free on the Money tab; send money from the chat with your MoMo menu.")).toBeVisible();
  // No smart rules in real mode: the networks don't share balances, and each transfer needs approval.
  await expect(page.getByText("No rules yet.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Automation" })).toHaveCount(0);
  for (const name of ["Withdraw", "Pay Bills", "Request"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await noDemoAnywhere(page);

  // Connect an account: the provider asks the person to approve it on their phone.
  await page.getByText("No wallet linked yet").click();
  await page.getByRole("button", { name: "Add an account" }).click();
  await expect(page.getByText(/Demo number/)).toHaveCount(0);
  await page.locator("#app-frame input[inputmode=numeric]").fill("024 400 1250");
  await page.getByRole("button", { name: "Continue" }).click();
  // Hubtel checks the number is an active wallet (and on which network); ownership is proven on
  // every payment by the network's own prompt on that phone.
  await expect(page.getByText("Number found")).toBeVisible();
  await expect(page.getByText(/will ask this phone to approve every payment/)).toBeVisible();
  await noDemoAnywhere(page);
  await page.getByRole("button", { name: "Connect account" }).click();
  await expect(page.getByText("MTN MoMo is connected.")).toBeVisible();
  await noDemoAnywhere(page);
  await page.getByRole("button", { name: "Back" }).first().click();
  // The network doesn't share the balance: say so, never a made-up GH₵0.00.
  await expect(page.getByText("Balance not shared").first()).toBeVisible();
  await expect(page.getByText("GH₵0.00")).toHaveCount(0);

  // Profile: personal only. No business or agent mode in the real app.
  await page.getByRole("button", { name: "Profile" }).click();
  await expect(page.getByRole("button", { name: "Switch to business mode" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch to agent mode" })).toHaveCount(0);
  await noDemoAnywhere(page);
  await page.getByRole("button", { name: "Money", exact: true }).click();

  // Pay. With one account there is nothing to choose, so the assistant doesn't ask.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("#assistant-text").fill("Send 5 cedis to 0558800487");
  await page.keyboard.press("Enter");
  // One question first (skippable): the reference, which goes to the provider with the payment.
  await expect(page.getByText(/One question: what should the reference say\?/)).toBeVisible();
  await page.getByRole("button", { name: "Food", exact: true }).click();
  await expect(page.getByText(/Send GH₵5\.00 to AMA MENSAH on MTN\?/)).toBeVisible();
  await expect(page.getByText(/Which account should I send/)).toHaveCount(0);
  // The confirmation in one plain sentence; the PIN is only ever typed on the network's own prompt.
  await expect(page.getByText(/Send GH₵5\.00 to AMA MENSAH, ending 0487, on MTN Mobile Money\?/)).toBeVisible();
  await expect(page.getByText(/Reference: “Food”/)).toBeVisible();
  await expect(page.getByText(/Your network will ask for your PIN on your phone\. I never see it\./)).toBeVisible();
  // "Yes", typed (or said), is the same as tapping Send.
  await page.locator("#assistant-text").fill("yes");
  await page.keyboard.press("Enter");
  // Approval happens on the provider's prompt on the phone: no stand-in buttons here.
  await expect(page.getByText("On your phone", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Simulate/ })).toHaveCount(0);
  await noDemoAnywhere(page);
  // The fake Hubtel marks it Paid and posts its callback: the server checks with Hubtel and
  // sends the payout itself, without waiting for the app.
  await answerPrompt("payment");
  expect(await (await fetch(`${LIVE_SITE}/__test/payouts`)).json()).toEqual({ count: 1 });
  await page.getByRole("button", { name: "I've approved it" }).click();
  // Hubtel accepted the payout ("0001", waiting): the app tracks it and never sends it again,
  // until Hubtel's payout status check confirms it.
  await expect(page.getByText(/Please don't send it again/)).toBeVisible();
  await page.getByRole("button", { name: "Check status with provider" }).click();
  await expect(page.getByText("Done. GH₵5.00 sent to AMA MENSAH (GH₵5.50 with the fee). The provider has confirmed it.")).toBeVisible();
  // Sent once: the callback, the app's tap and the status check never made a second payout.
  expect(await (await fetch(`${LIVE_SITE}/__test/payouts`)).json()).toEqual({ count: 1 });

  // No scripted sample phrases. Airtime has no billing partner yet: confirmed first, then the person's MTN MoMo menu.
  await expect(page.getByText(/tap a phrase/i)).toHaveCount(0);
  await page.locator("#assistant-text").fill("Buy 5 cedis airtime for me");
  await page.keyboard.press("Enter");
  const airtime = page.getByTestId("ussd-confirm");
  await expect(airtime).toContainText("Your own number");
  await expect(airtime).toContainText("GH₵5.00");
  await airtime.getByRole("button", { name: /Buy/ }).click();
  await expect(page.getByRole("link", { name: "Open *170#" })).toHaveAttribute("href", "tel:*170%23");
  await expect(page.getByTestId("ussd-airtime")).toContainText("GH₵5.00");
  await expect(page.getByTestId("not-live-yet")).toHaveCount(0);
  // A smart rule says plainly it isn't available yet.
  await page.locator("#assistant-text").fill("Keep 100 cedis in MoMo and move the rest to savings");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/What works now: reminders/).last()).toBeVisible();
  // Bank accounts: the Hubtel connection pays mobile money numbers only; said up front.
  await page.locator("#assistant-text").fill("Send 20 cedis to GCB account 1234567890");
  await page.keyboard.press("Enter");
  // Bank transfers go through the person's own bank's USSD menu: first, which bank they send from.
  await expect(page.locator("li").last()).toContainText("Which bank are you sending from?");
  await page.getByTestId("bank-choice").getByRole("button", { name: "GCB Bank" }).click();
  await expect(page.getByTestId("ussd-card").getByRole("link", { name: "Open *422#" })).toBeVisible();
  await expect(page.getByTestId("ussd-bank")).toContainText("1234567890");
  await noDemoAnywhere(page);

  // A Siri Shortcut link opens the confirmation for its request; a link never sends anything.
  const shortcut = { type: "SEND_MOMO", sourceCarrier: null, recipient: { query: "Ama", phone: "0558800487", name: null, bankCode: null, accountNumber: null, meterId: null, customerId: null }, networkOverride: null, networkSource: null, amountGhs: 12, reference: "rent", extraConfirmation: false, spokenLanguage: "en" };
  await page.goto(`/?intent=${Buffer.from(JSON.stringify(shortcut)).toString("base64url")}`);
  // A wallet is connected by now, so it is the payment partner's confirmation (registered name and fee).
  const payoutsBefore = await (await fetch(`${LIVE_SITE}/__test/payouts`)).json();
  await expect(page.getByText(/Send GH₵12\.00 to AMA MENSAH on MTN\?/).last()).toBeVisible();
  await expect(page.getByRole("region", { name: "Please confirm" })).toContainText("Reference: “Rent”");
  await expect(page.getByRole("button", { name: "Send to AMA" })).toBeVisible();
  await expect(page).not.toHaveURL(/intent=/);
  expect(await (await fetch(`${LIVE_SITE}/__test/payouts`)).json()).toEqual(payoutsBefore);
});

test("real mode: features still on sample data say they aren't available yet, and serve nothing made up", async ({ request }) => {
  for (const path of ["/api/bills/billers", "/api/cash/agents", "/api/agent/dashboard", "/api/admin/me", "/api/automation/rules"]) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(503);
    expect(await r.json()).toMatchObject({ error: "not_live_yet" });
  }
  // No test controls in real mode.
  expect((await request.post("/api/dev/incoming", { data: {} })).status()).toBe(404);
});

/** A stand-in microphone and voice: the test "says" each phrase in turn and hears what's spoken. */
function fakeVoice(phrases: string[]) {
  return ({ phrases }: { phrases: string[] }) => {
    const w = window as unknown as Record<string, unknown>;
    localStorage.setItem("voiceConsent", new Date().toISOString());
    const queue = [...phrases];
    const said: string[] = [];
    let starts = 0;
    w.__said = said;
    w.__starts = () => starts;
    class Recognition {
      lang = "";
      interimResults = false;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        starts++;
        const phrase = queue.shift();
        setTimeout(() => {
          if (phrase === undefined) this.onerror?.({ error: "no-speech" });
          else this.onresult?.({ results: [Object.assign([{ transcript: phrase, confidence: 0.95 }], { isFinal: true })] });
          this.onend?.();
        }, 150);
      }
      stop() {}
      abort() {
        this.onerror?.({ error: "aborted" });
        this.onend?.();
      }
    }
    class Utterance {
      lang = "";
      voice: unknown = null;
      rate = 1;
      onend: (() => void) | null = null;
      constructor(public text: string) {}
    }
    w.SpeechRecognition = Recognition;
    w.webkitSpeechRecognition = Recognition;
    w.SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ lang: "en-GB", name: "Google UK English Female" }],
        speak: (u: Utterance) => (said.push(u.text), setTimeout(() => u.onend?.(), 200)),
        cancel: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  };
}

/** Wallet card: "Link my MoMo wallet", then the number (the sign-in number is linked straight away). */
async function linkNumber(page: Page, phone: string) {
  const card = page.getByTestId("wallet-card");
  await card.getByTestId("wallet-start").click();
  await card.locator("#wallet-number").fill(phone);
  const chooseMtn = card.getByRole("button", { name: "MTN MoMo", exact: true });
  if (await chooseMtn.isVisible()) await chooseMtn.click();
  await card.getByTestId("wallet-link-next").click();
}

async function signInLive(page: Page, phone = PHONE) {
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("input[type=tel]").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(/We sent a 6-digit code/)).toBeVisible();
  await page.locator("#app-frame input:visible").first().fill(await smsCode(phone));
  await page.getByRole("button", { name: "Verify" }).click();
  // Already set up on this server (first test): straight in; otherwise finish onboarding.
  const personal = page.locator("#onboarding-name");
  const box = page.locator("#assistant-text");
  await expect(personal.or(box)).toBeVisible();
  if (await personal.isVisible()) {
    await page.getByRole("button", { name: "Continue" }).click();
    await page.locator("#app-frame input[type=checkbox]").check();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Finish" }).click();
    await page.getByRole("button", { name: "Open the app" }).click();
  }
  await expect(page.locator("#assistant-text")).toBeVisible();
}

test("a sign-in the server no longer knows (free test server restarted) goes back to sign-in, not 'connecting' forever", async ({ page }) => {
  await signInLive(page);
  // The server lost this device's session, as the free test server does when it sleeps or updates.
  await page.evaluate(() => localStorage.setItem("session", "forgotten-by-the-server"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("session"))).toBeNull();
  await expect(page.getByText(/Connecting to the server/)).toHaveCount(0);
});

test("chatting: hello, 'send money', then just 'Ama 20', and starters to tap after 'you don't understand'", async ({ page }) => {
  await signInLive(page);
  const box = page.locator("#assistant-text");
  const reply = page.locator("li").last();
  await box.fill("Hello");
  await box.press("Enter");
  // Worded differently when it's a repeat in the same chat (earlier tests use this account too).
  await expect(reply).toContainText(/help with your money|What can I do for you|Ready when you are/);
  await box.fill("send money");
  await box.press("Enter");
  await expect(reply).toContainText(/How much, and to whom|Who should get it, and how much|name or number, and the amount/);
  // The short answer completes the request: on a computer there are no phone contacts, so it asks for Ama's number.
  await box.fill("Ama 20");
  await box.press("Enter");
  // Either way it carried on with Ama: it asks for her number (contacts can be off on this test account).
  await expect(reply).toContainText(/I need their number|look up Ama/);
  await box.fill("you don't understand");
  await box.press("Enter");
  await expect(reply).toContainText("Sorry about that");
  await expect(page.getByTestId("reply-suggestions").getByRole("button", { name: "Check my airtime" })).toBeVisible();
});

test("link your MoMo: the sign-in number's network is suggested, confirmed once, then remembered", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("askNetwork", "1");
    if (!sessionStorage.getItem("linked")) localStorage.removeItem("momoNetwork");
  });
  await signInLive(page, THIRD_PHONE);
  const card = page.getByTestId("link-momo");
  await expect(card).toContainText("024 ••• 1260 looks like MTN MoMo. Is that right?");
  await page.getByTestId("link-momo-yes").click();
  await expect(card).toHaveCount(0);
  await expect(page.locator("li").last()).toContainText("Linked: MTN MoMo.");
  expect(await page.evaluate(() => localStorage.getItem("momoNetwork"))).toBe("mtn");
  await page.evaluate(() => sessionStorage.setItem("linked", "1"));
  await page.reload();
  await expect(page.locator("#assistant-text")).toBeVisible();
  await expect(page.getByTestId("link-momo")).toHaveCount(0);
});

test("other networks: asked once, then Telecel's own menu and steps", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("askNetwork", "1");
    localStorage.removeItem("momoNetwork");
  });
  await signInLive(page, NO_WALLET_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Send 5 cedis to 020 123 4567");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("Which network is your mobile money on?");
  await page.getByTestId("network-choice").getByRole("button", { name: "Telecel Cash" }).click();
  await expect(page.locator("li").last()).toContainText(/Telecel Cash/);
  await expect(page.locator("li").last()).not.toContainText("MTN");
  await box.fill("yes");
  await box.press("Enter");
  const card = page.getByTestId("ussd-card");
  await expect(card.getByRole("link", { name: "Open *110#" })).toBeVisible();
  await expect(card.getByTestId("ussd-steps")).toContainText("Telecel Cash User");
  await expect(card).not.toContainText(/MTN MoMo|MTN's/);
  expect(await page.evaluate(() => localStorage.getItem("momoNetwork"))).toBe("telecel");
  // Bills: Telecel's own Pay Bill menu.
  await box.fill("pay ECG 20 cedis");
  await box.press("Enter");
  // A bill is checked first, like a send.
  await expect(page.getByTestId("ussd-confirm")).toContainText("GH₵20.00");
  await box.fill("yes");
  await box.press("Enter");
  await expect(page.getByTestId("ussd-card").getByTestId("ussd-steps")).toContainText("Make Payments");
});

test("money reminders: set one by typing, see it, stop it (nothing is sent)", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Remind me to send Ama 50 cedis every Friday at 6pm");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("Every Friday at 18:00, I'll remind you to: “Send Ama 50 cedis”");
  await box.fill("my reminders");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("1. “Send Ama 50 cedis”, every Friday at 18:00");
  // One-off (PRD §5I): tomorrow, at 09:00 unless a time is said.
  await box.fill("Remind me to pay ECG tomorrow");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("at 09:00, I'll remind you to: “Pay ECG”");
  await box.fill("stop all my reminders");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText(/Stopped/);
});

test("Profile has no network or MoMo line section (the app works the SIM out itself)", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  await page.getByRole("navigation").getByRole("button", { name: "Profile" }).click();
  // Personal only: no Business or Agent mode in the real app.
  await expect(page.getByText(/Switch to business|Switch to agent/i)).toHaveCount(0);
  await expect(page.getByTestId("open-networks")).toHaveCount(0);
  await expect(page.getByTestId("momo-line")).toHaveCount(0);
});

test.describe("inside the Android app: download statement", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.8" });
  test("the statement is handed to the app to save in Downloads (a download link does nothing there)", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      w.__saved = null;
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.saveFile = (id: string, name: string, mime: string, text: string) => {
          w.__saved = { name, mime, text };
          setTimeout(() => w.__vfNative?.emit(JSON.stringify({ type: "file_saved", id, ok: true, name })), 20);
        };
      };
      install();
    });
    await signInLive(page, SIXTH_PHONE);
    const box = page.locator("#assistant-text");
    await box.fill("Payment made for GHS 25.00 to BOLT TECHNOLOGY. Current Balance: GHS 75.00. Transaction ID: 91234567301.");
    await box.press("Enter");
    await expect(page.locator("li").last()).toContainText("GH₵25.00");
    await page.getByRole("button", { name: "Money", exact: true }).click();
    await page.getByText("This month").click();
    await page.getByRole("button", { name: /Download statement/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __saved: unknown }).__saved)).not.toBeNull();
    const file = await page.evaluate(() => (window as unknown as { __saved: { name: string; mime: string; text: string } }).__saved);
    expect(file.name).toMatch(/^statement-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(file.mime).toBe("text/csv");
    expect(file.text).toContain("BOLT TECHNOLOGY");
  });
});

test.describe("inside the Android app: two SIMs", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.8" });
  test("the app is told the signed-in number (it picks the SIM with that number)", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      w.__ownPhone = null;
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.setOwnPhone = (n: string) => (w.__ownPhone = n);
      };
      install();
    });
    await signInLive(page, FIFTH_PHONE);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ownPhone: string | null }).__ownPhone)).toBe("+233244001280");
  });
});

test("your name: set in Profile, used in the greeting", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  await page.getByRole("navigation").getByRole("button", { name: "Profile" }).click();
  await page.locator("#profile-name-input").fill("Ama");
  await page.locator("#profile-name-input").press("Enter");
  await expect(page.getByTestId("profile-name")).toHaveText("Ama");
  // Who made the app, and the thank-you to HerSpace.
  await expect(page.getByTestId("about")).toContainText("Made in Ghana by IntegraFlow Systems Group.");
  await expect(page.getByTestId("about")).toContainText("HerSpace");
  const logo = page.getByRole("img", { name: "IntegraFlow Systems Group logo" });
  await expect(logo).toBeVisible();
  expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("img", { name: "HerSpace logo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Visit HerSpace" })).toHaveAttribute("href", /herspace/);
  await page.getByTestId("about").screenshot({ path: "test-results/about.png" });
  await expect(page.getByRole("link", { name: "Contact us on Snapchat: @integraflow" })).toHaveAttribute("href", "https://www.snapchat.com/add/integraflow");
  await page.getByRole("navigation").getByRole("button", { name: "Chat" }).click();
  const box = page.locator("#assistant-text");
  await box.fill("hello");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText(", Ama!");
});

test("Activity: a send through the MoMo menu is kept, with how it went", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Send 7 cedis to 020 765 4321");
  await box.press("Enter");
  await box.fill("yes");
  await box.press("Enter");
  await expect(page.getByTestId("menu-outcome")).toBeVisible();
  await page.getByTestId("menu-outcome").getByRole("button", { name: "It went through" }).click();
  await expect(page.getByTestId("menu-outcome-saved")).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "Activity" }).click();
  const list = page.getByTestId("menu-activity");
  await expect(list).toContainText("Sent money · 0207654321");
  await expect(list).toContainText("GH₵7.00");
  await expect(list).toContainText("Went through · you said");
  // Searchable: by number, and nothing for a name that isn't there.
  await page.locator("#activity-search").fill("0207654321");
  await expect(list).toContainText("0207654321");
  await page.locator("#activity-search").fill("nobody-like-this");
  await expect(page.getByTestId("menu-activity")).toHaveCount(0);
  await page.locator("#activity-search").fill("");
  // Real spending insights count it.
  await page.getByRole("navigation").getByRole("button", { name: "Chat" }).click();
  await page.locator("#assistant-text").fill("How much did I spend this week?");
  await page.locator("#assistant-text").press("Enter");
  await expect(page.locator("li").last()).toContainText("GH₵7.00");
  // And the Money tab sums up the month from the same records.
  await page.getByRole("button", { name: "Money", exact: true }).click();
  const month = page.getByTestId("spend-card");
  await expect(month).toContainText("This month");
  await expect(month).toContainText("Sent to people");
});

test("duplicate protection: the same send again within minutes is flagged on the confirm card", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Send 3 cedis to 020 765 4321");
  await box.press("Enter");
  const card = page.getByTestId("ussd-confirm");
  await expect(card).toContainText("MTN MoMo");
  await expect(card).toContainText("shows it before your PIN");
  await expect(page.getByTestId("repeat-warning")).toHaveCount(0);
  await card.getByRole("button", { name: /Send/ }).click();
  await expect(page.getByRole("link", { name: "Open *170#" })).toBeVisible();
  await box.fill("Send 3 cedis to 020 765 4321");
  await box.press("Enter");
  await expect(page.getByTestId("repeat-warning")).toContainText("You started this same payment");
  await expect(page.locator("li").last()).toContainText("Careful: you started this same payment");
  // "Same again": the last send, confirmed as usual (and flagged, since it was just made).
  await card.getByRole("button", { name: "Cancel" }).click();
  await box.fill("send the same again");
  await box.press("Enter");
  await expect(page.getByTestId("ussd-confirm")).toContainText("020 765 4321");
  await expect(page.getByTestId("ussd-confirm")).toContainText("GH₵3.00");
  await expect(page.getByTestId("repeat-warning")).toBeVisible();
});

test("wallet linked for free on the website: a pasted MoMo message gives the balance, Activity and spending", async ({ page }) => {
  await signInLive(page, FOURTH_PHONE);
  const box = page.locator("#assistant-text");
  await page.getByRole("button", { name: "Money", exact: true }).click();
  await expect(page.getByTestId("wallet-paste")).toBeVisible();
  await page.getByTestId("wallet-paste").click();
  await box.fill("Payment made for GHS 20.00 to KOFI BOATENG. Fee charged: GHS 0.20. Current Balance: GHS 100.30. Reference: Food. Transaction ID: 51234567891.");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("GH₵20.00 out to KOFI BOATENG. Your MTN MoMo balance after it: GH₵100.30");
  // The same message again isn't counted twice.
  await box.fill("Payment made for GHS 20.00 to KOFI BOATENG. Fee charged: GHS 0.20. Current Balance: GHS 100.30. Reference: Food. Transaction ID: 51234567891.");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("already have that message");
  // A fake "money received" text (the 'sent by mistake' scam): flagged, never recorded.
  await box.fill("You have received GHS 500.00 from KOFI. I sent it by mistake, please send it back. Call 0241234567");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("This looks like a scam");
  await expect(page.locator("li").last()).toContainText("Never send money “back” yourself");
  await box.fill("Is this real? Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Transaction ID: 51234567890.");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("I see no clear scam signs");
  // A low-balance alert on the linked wallet.
  await box.fill("Tell me when my balance is below 20 cedis");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("I'll tell you when your MoMo balance goes below GH₵20.00");
  await box.fill("my balance alert");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("below GH₵20.00");
  // The balance answer uses it, with its time.
  await box.fill("Show my balance");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("MTN MoMo: GH₵100.30, from its message at");
  await page.getByRole("button", { name: "Money", exact: true }).click();
  await expect(page.getByTestId("wallet-balance")).toContainText("GH₵100.30");
  await expect(page.getByTestId("wallet-recent")).toContainText("To KOFI BOATENG");
  // Linked from messages: no contradicting GH₵0.00 partner balance or "no wallet linked yet" below it.
  await expect(page.getByText("Total accessible balance")).toHaveCount(0);
  await expect(page.getByText(/No wallet linked yet/)).toHaveCount(0);
  // And in Activity, searchable, marked as done by the network's own message.
  await page.getByRole("navigation").getByRole("button", { name: "Activity" }).click();
  const fromMessages = page.getByTestId("wallet-activity");
  await expect(fromMessages).toContainText("To KOFI BOATENG");
  await expect(fromMessages).toContainText("51234567891");
  await page.locator("#activity-search").fill("kofi");
  await expect(fromMessages).toContainText("GH₵20.00");
  await page.locator("#activity-search").fill("nobody-like-this");
  await expect(page.getByTestId("wallet-activity")).toHaveCount(0);
});

test.describe("inside the Android app: wallet from MoMo messages", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.7" });
  test("turned on by the person: the last 30 days are read, and new messages update the balance", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      let on = false;
      const emit = (e: object) => setTimeout(() => w.__vfNative?.emit(JSON.stringify(e)), 20);
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.momoSmsStatus = () => (on ? "on" : "off");
        w.VFNative.momoSmsStart = (id: string) => {
          on = true;
          emit({ type: "momo_sms_status", id, status: "on" });
        };
        w.VFNative.momoSmsStop = () => (on = false);
        w.VFNative.momoSmsReady = () => {};
        // A month of real-sized messages (well over the server's 16 KB per request), each with the
        // networks' safety line, which must not hide them.
        w.VFNative.momoHistory = (id: string) =>
          emit({
            type: "momo_sms_history",
            id,
            status: "ok",
            from_momo: 90,
            with_secret: 0,
            messages: Array.from({ length: 90 }, (_, i) => ({
              sender: "MobileMoney",
              body: `Payment received for GHS 1.00 from AMA MENSAH. Current Balance: GHS ${(70 + i).toFixed(2)}. Available Balance: GHS ${(70 + i).toFixed(2)}. Reference: susu ${i}. Transaction ID: ${61234567000 + i}. TRANSACTION FEE: 0.00. Never share your PIN or OTP with anyone. MTN will never ask for your PIN.`,
              at: Date.now() - 3_600_000 * (i + 1),
            })),
          });
        w.__newMomo = () => emit({ type: "momo_sms", id: "momo1", sender: "MobileMoney", body: "Payment made for GHS 15.00 to JOE STORES. Current Balance: GHS 55.00. Transaction ID: 61234567891.", at: Date.now() });
      };
      install();
    });
    await signInLive(page, FOURTH_PHONE);
    await page.getByRole("button", { name: "Money", exact: true }).click();
    const card = page.getByTestId("wallet-card");
    // Unlink anything from an earlier test first, so this starts unlinked.
    if (await card.getByText("Unlink and delete what was read").isVisible()) await card.getByText("Unlink and delete what was read").click();
    await linkNumber(page, FOURTH_PHONE);
    await expect(page.getByTestId("wallet-balance")).toContainText("GH₵70.00");
    await expect(card.getByRole("status")).toContainText("Read 90 MoMo messages");
    await page.evaluate(() => (window as unknown as { __newMomo: () => void }).__newMomo());
    await expect(page.getByTestId("wallet-balance")).toContainText("GH₵55.00");
    await expect(page.getByTestId("wallet-recent")).toContainText("To JOE STORES");
  });
});

test("while a payment waits for yes or no, a short new request is handled, not 'say yes or no'", async ({ page }) => {
  await signInLive(page, FOURTH_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Send 4 cedis to 020 765 4321");
  await box.press("Enter");
  await expect(page.getByTestId("ussd-confirm")).toBeVisible();
  await box.fill("Call 024 123 4567");
  await box.press("Enter");
  await expect(page.getByTestId("call-card")).toBeVisible();
  await expect(page.locator("li").last()).not.toContainText("Say yes to send");
  await box.fill("hmm");
  await box.press("Enter");
  await expect(page.locator("li").last()).not.toContainText("Say yes to send");
});

test.describe("inside the Android app: wallet, the harder cases", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.7" });
  test("SMS refused first, then allowed; Telecel and AT messages; a code message is never used; unlinking stops it", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      let on = false;
      let tries = 0;
      const emit = (e: object) => setTimeout(() => w.__vfNative?.emit(JSON.stringify(e)), 20);
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.momoSmsStatus = () => (on ? "on" : "off");
        // The first time, the person taps "Don't allow" on Android's SMS question.
        w.VFNative.momoSmsStart = (id: string) => {
          tries++;
          if (tries === 1) {
            emit({ type: "momo_sms_status", id, status: "no_permission" });
            return;
          }
          on = true;
          emit({ type: "momo_sms_status", id, status: "on" });
        };
        w.VFNative.momoSmsStop = () => {
          on = false;
          w.__stopped = true;
        };
        w.VFNative.momoSmsReady = () => {};
        w.VFNative.momoHistory = (id: string) => emit({ type: "momo_sms_history", id, status: "ok", messages: [] });
        w.__momo = (sender: string, body: string, n: number) => emit({ type: "momo_sms", id: `momo-${n}`, sender, body, at: Date.now() + n });
      };
      install();
    });
    await signInLive(page, FOURTH_PHONE);
    await page.getByRole("button", { name: "Money", exact: true }).click();
    const card = page.getByTestId("wallet-card");
    if (await card.getByText("Unlink and delete what was read").isVisible()) await card.getByText("Unlink and delete what was read").click();
    await page.screenshot({ path: "test-results/wallet-1-unlinked.png" });

    // Refused: nothing linked, and the card says what to do.
    await linkNumber(page, FOURTH_PHONE);
    await expect(card.getByTestId("wallet-link")).toBeVisible();
    await expect(page.getByTestId("wallet-balance")).toHaveCount(0);
    await page.screenshot({ path: "test-results/wallet-2-refused.png" });

    // Allowed the second time. No MoMo message in the last 30 days: it says it's linked and waiting.
    await card.getByTestId("wallet-link").click();
    await expect(card.getByTestId("wallet-waiting")).toBeVisible();
    await page.screenshot({ path: "test-results/wallet-2b-waiting.png" });

    const send = (sender: string, body: string, n: number) => page.evaluate(([a, b, c]) => (window as any).__momo(a, b, c), [sender, body, n] as const);
    // A message with a code in it (the phone drops these; the server must refuse it too).
    await send("MobileMoney", "Your OTP is 482913. Current Balance: GHS 999.00. Transaction ID: 71234567899.", 1);
    await page.waitForTimeout(800);
    await expect(page.getByText("GH₵999.00")).toHaveCount(0);

    // A real MTN payment, then one from another network's wallet.
    await send("MobileMoney", "Payment made for GHS 12.00 to ABENA FOODS. Current Balance: GHS 88.00. Transaction ID: 71234567890.", 2);
    await expect(page.getByTestId("wallet-balance")).toContainText("GH₵88.00");
    await expect(page.getByTestId("wallet-recent")).toContainText("ABENA FOODS");
    // Another network's wallet: its own balance line, next to MTN's.
    await send("T-CASH", "Payment made for GHS 5.00 to KWAME ADU. Current Balance: GHS 40.00. Transaction ID: 81234567890.", 3);
    await page.waitForTimeout(800);
    await page.screenshot({ path: "test-results/wallet-3-linked.png" });

    // Unlink: the phone is told to stop, and what was read is gone.
    await card.getByText("Unlink and delete what was read").click();
    await expect(card.getByTestId("wallet-start")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__stopped)).toBe(true);
    await expect(page.getByTestId("wallet-balance")).toHaveCount(0);
  });
});

test("who owes who: written down in the chat, paid back from a MoMo message, on the Money tab", async ({ page }) => {
  await signInLive(page, FOURTH_PHONE);
  const box = page.locator("#assistant-text");
  const say = async (words: string) => {
    await box.fill(words);
    await box.press("Enter");
  };
  await say("Efua owes me 50");
  await expect(page.locator("li").last()).toContainText("Efua owes you GH₵50.00");
  await say("I owe Kwesi 20");
  await expect(page.locator("li").last()).toContainText("you owe Kwesi GH₵20.00");
  // Efua pays 30 by MoMo: the network's message pays it down by itself.
  await say("Payment received for GHS 30.00 from EFUA ASANTE. Current Balance: GHS 75.00. Transaction ID: 91234567001.");
  await expect(page.locator("li").last()).toContainText("GH₵30.00");
  await say("Who owes me?");
  await expect(page.locator("li").last()).toContainText("Owed to you: Efua GH₵20.00");
  await say("I paid Kwesi back 20");
  await expect(page.locator("li").last()).toContainText("You've paid Kwesi everything back");
  await page.getByRole("button", { name: "Money", exact: true }).click();
  const card = page.getByTestId("debts-card");
  await expect(card.getByTestId("debts-owed-to-me")).toContainText("Efua");
  await expect(card.getByTestId("debts-owed-to-me")).toContainText("GH₵20.00");
  await expect(card.getByTestId("debts-i-owe")).toHaveCount(0);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/debts-card.png" });
  // Clean up so the test can run again.
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await say("Forget Efua's debt");
  await expect(page.locator("li").last()).toContainText("Forgotten");
});

test("did someone really send me money: yes only from a MoMo message; a 'sent by mistake' claim gets a warning", async ({ page }) => {
  await signInLive(page, FOURTH_PHONE);
  const box = page.locator("#assistant-text");
  const say = async (words: string) => {
    await box.fill(words);
    await box.press("Enter");
  };
  await say("Payment received for GHS 120.00 from YAW DARKO. Current Balance: GHS 195.00. Transaction ID: 91234567050.");
  await expect(page.locator("li").last()).toContainText("GH₵120.00");
  await say("Did Yaw send me 120?");
  await expect(page.locator("li").last()).toContainText("Yes, the network's own message shows it: GH₵120.00 from YAW DARKO");
  await expect(page.locator("li").last()).toContainText("91234567050");
  await say("Kojo says he sent me 300 by mistake");
  await expect(page.locator("li").last()).toContainText("No: I don't see GH₵300.00 from Kojo");
  await expect(page.locator("li").last()).toContainText("don't send anything back yourself");
  await page.screenshot({ path: "test-results/money-check.png" });
});

test("linking another MoMo number: a code is texted to it, then the wallet shows the number as yours", async ({ page }) => {
  await signInLive(page, FOURTH_PHONE);
  await page.getByRole("button", { name: "Money", exact: true }).click();
  const card = page.getByTestId("wallet-card");
  if (await card.getByText("Unlink and delete what was read").isVisible()) await card.getByText("Unlink and delete what was read").click();
  await card.getByTestId("wallet-start").click();
  await card.locator("#wallet-number").fill("020 123 4567");
  await card.getByRole("button", { name: "Telecel Cash", exact: true }).click();
  await card.getByTestId("wallet-link-next").click();
  await expect(card.getByText("We texted a 6-digit code to 020 123 4567")).toBeVisible();
  const r = (await (await fetch(`${LIVE_SITE}/__test/sms?to=${encodeURIComponent("+233201234567")}`)).json()) as { text: string };
  await card.locator("#wallet-code").fill("000000" === /(\d{6})/.exec(r.text)![1] ? "111111" : "000000");
  await card.getByTestId("wallet-link-next").click();
  await expect(card.getByText("That code isn't right.")).toBeVisible();
  await card.locator("#wallet-code").fill(/(\d{6})/.exec(r.text)![1]!);
  await card.getByTestId("wallet-link-next").click();
  await expect(card.getByTestId("wallet-number")).toContainText("Telecel Cash · 020 123 4567");
  await expect(card.getByTestId("wallet-paste")).toBeVisible();
});

test("calling by voice: the dialer link is ready with the number; nothing is dialled by itself on a computer", async ({ page }) => {
  await signInLive(page, THIRD_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Call 024 123 4567");
  await box.press("Enter");
  const card = page.getByTestId("call-card");
  await expect(card.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:0241234567");
  await expect(page.locator("li").last()).toContainText("Press call when you're ready");
  // Someone with no number here: asked for it, never guessed.
  await box.fill("Call my mum");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("I don't have a number for my mum");
  await expect(card).toHaveCount(0);
});

test("savings goals: set and added to in the chat, with progress on the Money tab", async ({ page }) => {
  await signInLive(page, THIRD_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Save 500 cedis for school fees by March");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText(/your “School fees” goal is GH₵500\.00 by 31 March 20\d\d/);
  await box.fill("I saved 50 for school fees");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("GH₵50.00 added to “School fees”. You have GH₵50.00 of GH₵500.00");
  await box.fill("I took 100 from my school fees savings");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("more than you've put aside");
  await page.getByRole("button", { name: "Money", exact: true }).click();
  const goal = page.getByTestId("goal");
  await expect(goal).toContainText("School fees");
  await expect(goal).toContainText("GH₵50.00 / GH₵500.00");
  await expect(goal.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
  await expect(goal).toContainText(/By 31 March 20\d\d/);
});

test("spending limit: set by voice, and a payment over it is stopped before confirming", async ({ page }) => {
  await signInLive(page, NO_WALLET_PHONE);
  const box = page.locator("#assistant-text");
  await box.fill("Don't let me spend more than 5 cedis a day");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("no more than GH₵5.00 a day");
  await box.fill("Send 50 cedis to 020 765 4321");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("I stopped this: GH₵50.00 would take you over your limit of GH₵5.00 a day");
  await expect(page.getByTestId("ussd-card")).toHaveCount(0);
  await box.fill("remove my daily limit");
  await box.press("Enter");
  await expect(page.locator("li").last()).toContainText("Removed that limit");
});

test("talking hands-free: it listens again after each spoken reply, until 'stop'", async ({ page }) => {
  await page.addInitScript(fakeVoice([]), { phrases: ["What can you do", "Check my airtime"] });
  await signInLive(page);
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  // First reply spoken, then it listened again by itself and heard "Check my airtime".
  await expect(page.getByRole("link", { name: "Open *124#" })).toBeVisible();
  const said = (await page.evaluate(() => (window as unknown as { __said: string[] }).__said)) as string[];
  expect(said[0]).toMatch(/open your MTN MoMo menu \(star 1 7 0 hash\)/);
  expect(said.at(-1)).toMatch(/Tap Open star 1 2 4 hash/);
  for (const s of said) expect(s).not.toMatch(/[*#“”]/);
  // MTN's menu needs a tap, so the conversation stops there instead of listening on.
  await expect(page.getByTestId("talking")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __starts: () => number }).__starts())).toBe(2);
  // On a computer the card says the dialer only opens on a phone.
  await expect(page.getByTestId("ussd-computer")).toBeVisible();
});

test("voice mode: the switch opens the talking screen, it listens, answers in captions, and End closes it", async ({ page }) => {
  await page.addInitScript(fakeVoice([]), { phrases: ["What can you do", "Check my airtime"] });
  await signInLive(page);
  const toggle = page.getByRole("switch", { name: "Voice mode" });
  await toggle.click();
  const mode = page.getByTestId("voice-mode");
  await expect(mode).toBeVisible();
  // It heard both phrases hands-free; MTN's menu needs a tap on the web, so it pauses with a way to the card.
  await expect(page.getByTestId("voice-mode-heard")).toContainText("Check my airtime");
  await expect(mode).toHaveAttribute("data-status", "paused");
  await expect(page.getByTestId("voice-mode-reply")).toContainText("*124#");
  await page.getByRole("button", { name: "See details" }).click();
  await expect(mode).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open *124#" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Remembered: on again, and a reload opens straight into voice mode (waiting for a tap).
  await toggle.click();
  await page.getByRole("button", { name: "End" }).first().click();
  await expect(mode).toHaveCount(0);
  await toggle.click();
  await page.reload();
  await expect(page.getByTestId("voice-mode")).toBeVisible();
});

test("talking hands-free ends when the person says stop", async ({ page }) => {
  await page.addInitScript(fakeVoice([]), { phrases: ["What can you do", "stop"] });
  await signInLive(page);
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __starts: () => number }).__starts())).toBe(2);
  // After "stop" it doesn't listen a third time.
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("talking")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __starts: () => number }).__starts())).toBe(2);
});

/**
 * A stand-in for the Android app's window.VFNative (android/MainActivity.java): the phone hears
 * `phrases`, answers *124# with `mtnSays`, and records what was dialled and said.
 */
function fakeAndroidApp() {
  return ({ phrases, mtnSays, pinScreen }: { phrases: string[]; mtnSays: string; pinScreen?: string }) => {
    localStorage.setItem("voiceConsent", JSON.stringify({ version: 1, at: new Date().toISOString() }));
    const w = window as unknown as Record<string, any>;
    const emit = (e: object) => setTimeout(() => w.__vfNative?.emit(JSON.stringify(e)), 30);
    w.__phone = { said: [] as string[], asked: [] as string[], plans: [] as object[], listens: 0 };
    w.VFNative = {
      status: () => JSON.stringify({ version: "0.1.0", call: true, mic: true, menus: true }),
      askUssd: (id: string, code: string) => {
        w.__phone.asked.push(code);
        emit({ type: "ussd", id, status: "result", text: mtnSays });
      },
      runUssd: (id: string, plan: string) => {
        w.__phone.asked.push(JSON.parse(plan).code);
        w.__phone.plans.push(JSON.parse(plan));
        emit({ type: "ussd", id, status: "filling", text: null });
        if (pinScreen) setTimeout(() => emit({ type: "ussd", id, status: "pin", text: pinScreen }), 200);
      },
      dial: (id: string, code: string) => w.__phone.asked.push(code),
      openMenuSettings: () => {},
      listen: (id: string) => {
        const text = phrases[w.__phone.listens++];
        if (text) emit({ type: "listen", id, event: "final", text, confidence: 0.9 });
        else emit({ type: "listen", id, event: "error", error: "no-speech" });
        setTimeout(() => emit({ type: "listen", id, event: "end" }), 40);
      },
      stopListening: () => {},
      voices: () => JSON.stringify([{ name: "en-gb-x-gba-local", lang: "en-GB" }]),
      speak: (id: string, text: string) => {
        w.__phone.said.push(text);
        emit({ type: "tts", id, event: "end" });
      },
      stopSpeaking: () => {},
    };
  };
}

test.describe("inside the Android app", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.1.0" });
  test("asked by voice, the phone dials *124# itself and reads MTN's answer aloud", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: ["Check my airtime"], mtnSays: "Your airtime balance is GHS 3.20" });
    await signInLive(page);
    await page.getByRole("button", { name: "Voice", exact: true }).click();
    await expect(page.getByTestId("ussd-native")).toContainText("Your airtime balance is GHS 3.20");
    const phone = await page.evaluate(() => (window as unknown as { __phone: { said: string[]; asked: string[] } }).__phone);
    expect(phone.asked).toEqual(["*124#"]);
    // The reply doesn't ask for a tap: the phone did it.
    await expect(page.getByText("Checking your airtime with MTN…")).toBeVisible();
    await expect(page.getByText(/Tap “Open/)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __phone: { said: string[] } }).__phone.said.at(-1))).toBe("MTN says: Your airtime balance is 3 Ghana cedis 20 pesewas");
    // No dialer-only notes inside the app.
    await expect(page.getByTestId("ussd-computer")).toHaveCount(0);
    await expect(page.getByText(/some iPhones/)).toHaveCount(0);
    await expect(page.getByTestId("get-android-app")).toHaveCount(0);
    // Going to Activity and back to the chat shows the answer again, but never dials or reads it again.
    const saidBefore = phone.said.length;
    await page.getByRole("button", { name: "Activity", exact: true }).first().click();
    await page.getByRole("button", { name: "Chat", exact: true }).first().click();
    await expect(page.getByText("Checking your airtime with MTN…")).toBeVisible();
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => (window as unknown as { __phone: { said: string[]; asked: string[] } }).__phone);
    expect(after.asked).toEqual(["*124#"]);
    expect(after.said.length).toBe(saidBefore);
  });
});

test.describe("inside the Android app: sending", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.1.0" });
  test("asked by voice, it confirms first, then the phone goes through *170# itself and stops at the PIN", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), {
      phrases: ["Send 2 cedis to 0244001250 for food", "yes"],
      mtnSays: "",
      pinScreen: "Transfer GHS 2.00 to ZELIA AWINI. Fee GHS 0.00. Enter MM PIN",
    });
    await signInLive(page, NO_WALLET_PHONE);
    await page.getByRole("button", { name: "Voice", exact: true }).click();
    // The phone dials only after the yes, and with the live-card words for MTN's screens.
    await expect(page.getByTestId("ussd-native")).toContainText(/PIN/);
    const phone = await page.evaluate(() => (window as unknown as { __phone: { said: string[]; asked: string[]; plans: Record<string, unknown>[] } }).__phone);
    expect(phone.asked).toEqual(["*170#"]);
    expect(phone.plans[0]).toMatchObject({
      code: "*170#",
      menu: ["Transfer Money", "MoMo User"],
      number: "0244001250",
      amount: "2",
      reference: "Food",
      speak: true,
      words: { working: "Going through MTN's menu…", pinBefore: "MTN shows:" },
      flow: { flow: "SEND_MOMO_ON_NET", phone: "0244001250", amountPesewas: "200", reference: "Food" },
    });
    expect(JSON.stringify(phone.plans[0])).not.toMatch(/"pin"\s*:/i);
    expect(phone.said.join(" | ")).toMatch(/Please confirm: send 2 Ghana cedis to 0 2 4, 4 0 0, 1 2 5 0, reference Food.*Say yes or no/);
  });
});

test.describe("inside the Android app: data bundles", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.3.9" });
  test("a bundle named in the request is chosen on the network's own list, with no reading out", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.status = () => JSON.stringify({ version: "0.3.9", call: true, mic: true, menus: true });
      };
      install();
    });
    await signInLive(page, THIRD_PHONE);
    await page.locator("#assistant-text").fill("buy 1GB data");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ussd-bundle")).toContainText("1GB");
    const plans = () => page.evaluate(() => (window as unknown as { __phone: { plans: Record<string, unknown>[] } }).__phone.plans);
    await expect.poll(async () => (await plans()).length).toBe(1);
    expect((await plans())[0]).toMatchObject({ code: "*138#", menu: ["1GB", "1 GB"], say: ["1GB", "1 GB"], guided: true, amount: null });
  });
});

test("on the website, a photo of an ECG bill is read in the browser and becomes a bill payment to check", async ({ page }) => {
  test.setTimeout(120_000);
  await signInLive(page, THIRD_PHONE);
  // The website reads the photo itself (no Android app): the same checks as the phone's reader.
  await page.getByTestId("bill-photo-input").setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures/ecg-bill.png"));
  const check = page.getByTestId("ussd-confirm");
  await expect(check).toBeVisible({ timeout: 90_000 });
  await expect(check).toContainText("ECG");
  await expect(check).toContainText("01234567890");
  await expect(check).toContainText("GH₵120.50");
});

test.describe("inside the Android app: buying airtime", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.2" });
  test("'buy 5 cedis airtime for…' is confirmed first, then the phone goes through the MoMo menu with the amount and number", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.status = () => JSON.stringify({ version: "0.4.2", call: true, mic: true, menus: true });
      };
      install();
    });
    await signInLive(page, THIRD_PHONE);
    await page.locator("#assistant-text").fill("buy 5 cedis airtime for 0241234567");
    await page.keyboard.press("Enter");
    const check = page.getByTestId("ussd-confirm");
    await expect(check).toContainText("024 123 4567");
    await expect(check).toContainText("GH₵5.00");
    const plans = () => page.evaluate(() => (window as unknown as { __phone: { plans: Record<string, unknown>[] } }).__phone.plans);
    // Nothing is dialled before the yes.
    expect(await plans()).toEqual([]);
    await check.getByRole("button", { name: /Buy/ }).click();
    await expect.poll(async () => (await plans()).length).toBe(1);
    expect((await plans())[0]).toMatchObject({ code: "*170#", number: "0241234567", amount: "5", say: ["airtime", "airtime", "other"], guided: true });
  });
});

test("on the website, a photo of a shop receipt with a MoMo number becomes a send to check", async ({ page }) => {
  test.setTimeout(120_000);
  await signInLive(page, THIRD_PHONE);
  await page.getByTestId("bill-photo-input").setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures/shop-receipt.png"));
  const check = page.getByTestId("ussd-confirm");
  await expect(check).toBeVisible({ timeout: 90_000 });
  await expect(check).toContainText("024 123 4567");
  await expect(check).toContainText("GH₵85.50");
  await expect(check).toContainText("INV-1043");
  await expect(page.getByText("From the photo: pay GH₵85.50 to 0241234567")).toBeVisible();
  // Cancel, then straight away a photo of a bill: read too, never dropped while the reply finishes.
  await check.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("bill-photo-input").setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures/ecg-bill.png"));
  await expect(page.getByTestId("ussd-confirm")).toContainText("01234567890", { timeout: 90_000 });
});

test("on the website, a supermarket receipt with only a total says the total and asks who to pay (no payee guessed)", async ({ page }) => {
  test.setTimeout(120_000);
  await signInLive(page, THIRD_PHONE);
  await page.getByTestId("bill-photo-input").setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures/shop-total-only.png"));
  await expect(page.getByText(/I can see a total of GH₵164\.00, but not who to pay/)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("ussd-confirm")).toHaveCount(0);
});

test.describe("inside the Android app: the network from the SIM", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.4.9" });
  test("no network chosen: the SIM's network is used (never asked, never guessed from the number), and MoMo dials on that SIM", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("askNetwork", "1");
      localStorage.removeItem("momoNetwork");
    });
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      w.__usedSim = null;
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.simCards = () => JSON.stringify([{ slot: 0, subscriptionId: 3, carrierName: "Telecel GH", mccmnc: "62002", number: "", isDefaultVoice: true }]);
        w.VFNative.useSim = (id: number) => ((w.__usedSim = id), true);
      };
      install();
    });
    await signInLive(page, THIRD_PHONE);
    const box = page.locator("#assistant-text");
    await box.fill("Send 5 cedis to 0207654321");
    await box.press("Enter");
    await expect(page.getByTestId("ussd-confirm")).toContainText("Telecel Cash");
    expect(await page.evaluate(() => (window as unknown as { __usedSim: number | null }).__usedSim)).toBe(3);
    await page.getByRole("button", { name: "Money", exact: true }).click();
    const card = page.getByTestId("wallet-card");
    if (await card.getByText("Unlink and delete what was read").isVisible()) await card.getByText("Unlink and delete what was read").click();
    await card.getByTestId("wallet-start").click();
    await expect(card.getByTestId("wallet-sim-network")).toContainText("Telecel Cash, from your SIM");
  });
});

test.describe("on an Android phone", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });
  test("MTN's menu opens by itself right after typing", async ({ page }) => {
    await signInLive(page);
    await page.locator("#assistant-text").fill("Check my airtime");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Opening \*124# on your phone…/)).toBeVisible();
    await expect(page.getByTestId("ussd-computer")).toHaveCount(0);
    // The Android app is offered, and the site serves it.
    await expect(page.getByTestId("get-android-app")).toBeVisible();
    const apk = await page.request.get("/download/voice-finance.apk");
    expect(apk.status()).toBe(200);
    expect(apk.headers()["content-type"]).toBe("application/vnd.android.package-archive");
  });
});

test.describe("inside the Android app: scanning a bill", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 VoiceFinanceApp/0.3.9" });
  test("a photo of an ECG bill becomes a bill payment to check, with the meter number and amount from the bill", async ({ page }) => {
    await page.addInitScript(fakeAndroidApp(), { phrases: [], mtnSays: "" });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      // The words the phone read from the photo (the photo itself never reaches the page).
      const read = "ELECTRICITY COMPANY OF GHANA\nMeter No: 0123 4567 890\nPrevious balance GHS 20.00\nAmount Due: GHS 120.50";
      const install = (): void => {
        if (!w.VFNative) {
          setTimeout(install, 5);
          return;
        }
        w.VFNative.scanBill = (id: string) => setTimeout(() => w.__vfNative?.emit(JSON.stringify({ type: "scan", id, text: read, error: null })), 30);
      };
      install();
    });
    await signInLive(page);
    await page.getByRole("button", { name: "Scan a bill" }).first().click();
    await expect(page.locator("li", { hasText: "Pay ECG bill 120.50 cedis for meter 01234567890" })).toBeVisible();
    // Checked before anything is dialled: what was read from the bill, with Pay and Cancel.
    const check = page.getByTestId("ussd-confirm");
    await expect(check).toContainText("ECG");
    await expect(check).toContainText("01234567890");
    await expect(check).toContainText("GH₵120.50");
    expect(await page.evaluate(() => (window as unknown as { __phone: { asked: string[] } }).__phone.asked)).toEqual([]);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await check.getByRole("button", { name: /Pay GH₵120.50/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __phone: { asked: string[] } }).__phone.asked)).toEqual(["*170#"]);
  });
});

test("budgets by category from MoMo messages, a susu counted from a payment to the collector, a bill's due day", async ({ page }) => {
  await signInLive(page, FIFTH_PHONE);
  const box = page.locator("#assistant-text");
  const say = async (words: string) => {
    await box.fill(words);
    await box.press("Enter");
  };
  const last = () => page.locator("li").last();
  await say("Set a 100 budget for transport");
  await expect(last()).toContainText("GH₵100.00 a month for transport");
  // A ride and fuel paid by MoMo: sorted into transport by who was paid.
  await say("Payment made for GHS 40.00 to BOLT TECHNOLOGY. Current Balance: GHS 160.00. Transaction ID: 91234567201.");
  await expect(last()).toContainText("GH₵40.00");
  await say("Payment made for GHS 70.00 to GOIL ACHIMOTA. Current Balance: GHS 90.00. Transaction ID: 91234567202.");
  await expect(last()).toContainText("GH₵70.00");
  await say("How is my budget?");
  await expect(last()).toContainText("GH₵110.00 of GH₵100.00 (over)");

  await say("I pay 20 into my susu every week to Akos");
  await expect(last()).toContainText("Akos, GH₵20.00 a week");
  await say("Payment made for GHS 20.00 to AKOSUA AKOS. Current Balance: GHS 70.00. Transaction ID: 91234567203.");
  await expect(last()).toContainText("GH₵20.00");
  await say("I paid my susu");
  await expect(last()).toContainText("GH₵40.00 in 2 payments");

  await say("My DStv is due on the 12th");
  await expect(last()).toContainText("the 11th of every month");
  await expect(last()).toContainText("Pay my DStv bill");

  await page.getByRole("button", { name: "Money", exact: true }).click();
  const budgets = page.getByTestId("budgets-card");
  await expect(budgets.getByTestId("budget")).toHaveAttribute("data-state", "over");
  await expect(budgets).toContainText("Over by GH₵10.00");
  // The susu payment is saving, not spending: only the two rides count this month.
  await expect(page.getByText("Sent to people")).toHaveCount(0);
  const susu = page.getByTestId("susu-card");
  await expect(susu.getByTestId("susu")).toContainText("GH₵40.00");
  await expect(susu).toContainText("paid 2 times");
  await budgets.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/budgets-susu.png" });
  await susu.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/susu-card.png" });
  // Clean up so the test can run again.
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await say("Remove my transport budget");
  await expect(last()).toContainText("Removed your transport budget");
  await say("Remove my susu");
  await expect(last()).toContainText("Removed Akos");
  await say("my reminders");
  await expect(last()).toContainText("Your reminders: 1.");
  await say("stop reminder 1");
  await expect(last()).toContainText("Stopped");
});

test.describe("on an iPhone in Safari", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", viewport: { width: 390, height: 844 } });
  test("a one-time tip to add the website to the Home Screen", async ({ page }) => {
    await signInLive(page, SIXTH_PHONE);
    const hint = page.getByTestId("iphone-hint");
    await expect(hint).toContainText("Add to Home Screen");
    await page.screenshot({ path: "test-results/iphone-hint.png" });
    await hint.getByRole("button", { name: "Close" }).click();
    await expect(hint).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#assistant-text")).toBeVisible();
    await expect(page.getByTestId("iphone-hint")).toHaveCount(0);
  });
});
