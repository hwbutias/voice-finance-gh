import { describe, expect, it } from "vitest";
import { pesewas, type Pesewas } from "../src/money.js";
import type { FinancialProviderAdapter, ProviderCapabilities, ProviderResult, TransactionRequest } from "../src/provider/types.js";
import type { ProviderStatus } from "../src/lifecycle.js";
import { emptyIntent } from "../src/rails/catalog.js";
import { routeExecution, routeBank } from "../src/rails/index.js";
import { ApiPushAdapter, HUBTEL_SEND_FLOWS, apiCapabilitiesFor, bankApiCapabilitiesFor } from "../src/rails/adapters/api-push.js";
import { amountForMenu, nativeActionFor } from "../src/rails/adapters/android-ussd.js";
import { guidedHandoff, readShortcutLink, shortcutLink } from "../src/rails/adapters/guided-handoff.js";
import { DisabledOpenBankingAdapter, OpenBankingNotAvailableError } from "../src/rails/adapters/open-banking.js";
import type { PaymentIntent } from "../src/rails/types.js";

const hubtelCaps: ProviderCapabilities = {
  providerId: "hubtel",
  providerName: "Mobile Money",
  kind: "mobile_money",
  capabilities: ["link_account", "verify_recipient", "quote", "authorise", "submit", "status"],
  demo: false,
  simulatedPrompt: false,
};

const send = (over: Partial<PaymentIntent> = {}): PaymentIntent => ({
  ...emptyIntent("SEND_MOMO"),
  recipient: { ...emptyIntent("SEND_MOMO").recipient, query: "Ama", phone: "0558800487" },
  amountGhs: 5,
  reference: "food",
  ...over,
});

/** A stand-in provider that records calls (the real one is Hubtel, tested in tests/hubtel*.test.ts). */
function fakeProvider(status: ProviderStatus | "error" = "successful") {
  const calls: string[] = [];
  const ok = <T,>(value: T): Promise<ProviderResult<T>> => Promise.resolve({ ok: true, value });
  const provider = {
    getCapabilities: () => Promise.resolve(hubtelCaps),
    verifyRecipient: (r: { phoneE164: string }) => {
      calls.push(`name ${r.phoneE164}`);
      return ok({ registeredName: "AMA MENSAH", network: "MTN", phoneE164: r.phoneE164 });
    },
    quoteTransaction: (r: TransactionRequest) => {
      calls.push(`quote ${r.transactionId} ${r.amount}`);
      return ok({ quoteId: "q1", transactionId: r.transactionId, amount: r.amount, fee: pesewas(50), total: pesewas(r.amount + 50), expiresAt: "2026-12-19T10:05:00Z" });
    },
    initiateAuthorisation: (r: { transactionId: string }) => {
      calls.push(`authorise ${r.transactionId}`);
      return ok({ authorisationId: "a1", status: "awaiting_user_approval" as const, instructions: "Approve on your phone" });
    },
    submitTransaction: (transactionId: string) => {
      calls.push(`submit ${transactionId}`);
      return status === "error"
        ? Promise.resolve({ ok: false as const, error: "authorisation_not_approved" as const, message: "Waiting for approval" })
        : ok({ providerReference: `ref-${transactionId}`, status });
    },
    getTransactionStatus: (ref: string) => {
      calls.push(`status ${ref}`);
      return status === "error"
        ? Promise.resolve({ ok: false as const, error: "provider_unavailable" as const, message: "down" })
        : ok({ providerReference: ref, status });
    },
  } as unknown as FinancialProviderAdapter;
  return { provider, calls };
}

describe("API push on the provider contract (Hubtel in production)", () => {
  it("Hubtel's capabilities cover the four send flows; a simulated provider covers nothing", () => {
    expect(apiCapabilitiesFor(hubtelCaps, HUBTEL_SEND_FLOWS)).toEqual({ collections: true, disbursements: true, flowIds: [...HUBTEL_SEND_FLOWS] });
    expect(apiCapabilitiesFor({ ...hubtelCaps, demo: true }, HUBTEL_SEND_FLOWS).flowIds).toEqual([]);
    expect(apiCapabilitiesFor({ ...hubtelCaps, capabilities: ["quote", "authorise", "status"] }, HUBTEL_SEND_FLOWS).collections).toBe(false);
  });

  it("with Hubtel, sends go to the API on every platform online, and bank payouts never do (not in Hubtel's documents)", () => {
    const api = apiCapabilitiesFor(hubtelCaps, HUBTEL_SEND_FLOWS);
    for (const platform of ["ios", "android", "web"] as const) {
      for (const flowId of HUBTEL_SEND_FLOWS) expect(routeExecution({ platform, isOnline: true, flowId, apiCapabilities: api }).rail).toBe("API_PUSH");
    }
    const bankApi = bankApiCapabilitiesFor(null);
    expect(bankApi).toBeNull();
    const r = routeBank({
      platform: "web",
      isOnline: true,
      api: bankApi,
      intent: { direction: "MOMO_TO_BANK", bankCode: "gcb", accountNumber: "1234567890", walletPhone: "0244001250", walletCarrier: "MTN", amountGhs: 10, reference: null, spokenLanguage: "en" },
    });
    expect(r.rail).toBe("BANK_USSD_RAIL");
  });

  it("prepare: the registered name first, then the quote; nothing moves", async () => {
    const { provider, calls } = fakeProvider();
    const r = await new ApiPushAdapter(provider).prepare(send(), "hubtel:mtn-gh:233244001250", "tx-1");
    expect(r).toMatchObject({ ok: true, value: { recipientName: "AMA MENSAH", amount: 500, fee: 50, total: 550, recipientPhoneE164: "+233558800487" } });
    expect(calls).toEqual(["name +233558800487", "quote tx-1 500"]);
  });

  it("prepare refuses an incomplete or non-send intent before calling the provider", async () => {
    const { provider, calls } = fakeProvider();
    const a = new ApiPushAdapter(provider);
    expect((await a.prepare(send({ amountGhs: null }), "acc", "tx")).ok).toBe(false);
    expect((await a.prepare({ ...emptyIntent("CHECK_BALANCE") }, "acc", "tx")).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("authorise only what the person confirmed, and only before the quote expires", async () => {
    const { provider, calls } = fakeProvider();
    const a = new ApiPushAdapter(provider);
    const prepared = await a.prepare(send(), "acc", "tx-2");
    if (!prepared.ok) throw new Error("prepare failed");
    const p = prepared.value;
    expect((await a.authorise(p, { recipientName: "AMA OWUSU", total: p.total }, "2026-12-19T10:00:00Z")).ok).toBe(false);
    expect((await a.authorise(p, { recipientName: p.recipientName, total: pesewas(500) as Pesewas }, "2026-12-19T10:00:00Z")).ok).toBe(false);
    expect((await a.authorise(p, { recipientName: p.recipientName, total: p.total }, "2026-12-19T10:06:00Z")).ok).toBe(false);
    expect(await a.authorise(p, { recipientName: p.recipientName, total: p.total }, "2026-12-19T10:01:00Z")).toEqual({ ok: true, value: { authorisationId: "a1", instructions: "Approve on your phone" } });
    expect(calls.filter((c) => c.startsWith("authorise"))).toEqual(["authorise tx-2"]);
  });

  it("submit after approval: waiting is not a failure, and the provider's word decides", async () => {
    const prep = async (status: ProviderStatus | "error") => {
      const { provider } = fakeProvider(status);
      const a = new ApiPushAdapter(provider);
      const p = await a.prepare(send(), "acc", "tx-3");
      if (!p.ok) throw new Error("prepare failed");
      return a.submit(p.value, "a1");
    };
    expect(await prep("error")).toMatchObject({ ok: false, error: "awaiting_approval" });
    expect(await prep("successful")).toEqual({ ok: true, value: { providerReference: "ref-tx-3", status: "SUCCESS" } });
    expect(await prep("processing")).toMatchObject({ ok: true, value: { status: "PENDING" } });
    expect(await prep("unknown")).toMatchObject({ ok: true, value: { status: "PENDING_RECONCILE" } });
  });

  it("status: success only on the final word; pending too long or unclear is locked, never retried", async () => {
    const at = (status: ProviderStatus | "error", now: string) => new ApiPushAdapter(fakeProvider(status).provider).status("ref", "2026-12-19T10:00:00Z", now);
    expect(await at("successful", "2026-12-19T10:01:00Z")).toBe("SUCCESS");
    expect(await at("failed", "2026-12-19T10:01:00Z")).toBe("FAILED");
    expect(await at("pending", "2026-12-19T10:01:00Z")).toBe("PENDING");
    expect(await at("pending", "2026-12-19T10:31:00Z")).toBe("PENDING_RECONCILE");
    expect(await at("unknown", "2026-12-19T10:01:00Z")).toBe("PENDING_RECONCILE");
    expect(await at("error", "2026-12-19T10:01:00Z")).toBe("PENDING_RECONCILE");
  });
});

const noApi = { collections: false, disbursements: false, flowIds: [] };

describe("Android USSD: plans for the existing bridge (window.VFNative.runUssd)", () => {
  it("an MTN send becomes the same plan the app already runs", () => {
    const d = routeExecution({ platform: "android", isOnline: false, flowId: "MTN_SEND_MOMO", apiCapabilities: noApi, androidUssdEngineOn: true });
    expect(nativeActionFor(d, send())).toEqual({
      kind: "run",
      plan: { code: "*170#", menu: ["Transfer Money", "MoMo User"], number: "0558800487", amount: "5", reference: "food", readOnly: false },
    });
  });

  it("Telecel's documented send path, and a default reference", () => {
    const d = routeExecution({ platform: "android", isOnline: false, flowId: "TELECEL_SEND_MOMO", apiCapabilities: noApi, androidUssdEngineOn: true });
    expect(nativeActionFor(d, send({ reference: null, amountGhs: 12.5 }))).toMatchObject({ kind: "run", plan: { code: "*110#", menu: ["Send Money", "Telecel Cash User"], amount: "12.50", reference: "Payment" } });
  });

  it("transaction status walks its menu (not read-only, which would take the first screen as the answer)", () => {
    const d = routeExecution({ platform: "android", isOnline: false, flowId: "MTN_TXN_STATUS", apiCapabilities: noApi, androidUssdEngineOn: true });
    expect(nativeActionFor(d, null)).toMatchObject({ kind: "run", plan: { menu: ["My Wallet", "Statements", "Check Transaction Status"], readOnly: false } });
  });

  it("open-only decisions, or a send missing its number, only dial", () => {
    const off = routeExecution({ platform: "android", isOnline: false, flowId: "MTN_SEND_MOMO", apiCapabilities: noApi, androidUssdEngineOn: false });
    expect(nativeActionFor(off, send())).toEqual({ kind: "dial", code: "*170#" });
    const on = routeExecution({ platform: "android", isOnline: false, flowId: "MTN_SEND_MOMO", apiCapabilities: noApi, androidUssdEngineOn: true });
    expect(nativeActionFor(on, send({ recipient: { ...send().recipient, phone: null } }))).toEqual({ kind: "dial", code: "*170#" });
  });

  it("amounts as typed into menus", () => {
    expect(amountForMenu(5)).toBe("5");
    expect(amountForMenu(5.5)).toBe("5.50");
    expect(amountForMenu(0.1 + 0.2)).toBe("0.30");
  });
});

describe("Guided hand-off (iOS and web)", () => {
  it("a checklist and copy buttons from the catalog's steps, ending with the PIN on the network's screen", () => {
    const d = routeExecution({ platform: "ios", isOnline: false, flowId: "MTN_SEND_MOMO", apiCapabilities: noApi });
    const h = guidedHandoff(d, send(), { platform: "ios", isPhone: true });
    expect(h.telUrl).toBe("tel:*170%23");
    expect(h.checklist).toEqual([
      { kind: "dial", code: "*170#" },
      { kind: "choose", option: "Transfer Money" },
      { kind: "choose", option: "MoMo User" },
      { kind: "enter_phone", phone: "0558800487", again: false },
      { kind: "enter_phone", phone: "0558800487", again: true },
      { kind: "enter_amount", amount: "5" },
      { kind: "enter_reference", reference: "food" },
      { kind: "pin_on_network_screen" },
      { kind: "wait_for_confirmation" },
    ]);
    expect(h.copy.map((c) => c.field)).toEqual(["code", "phone", "amount", "reference"]);
    expect(h.warnings).toContain("not_tested_on_a_real_line");
  });

  it("on a computer there's no tel: link, only the code to dial on the phone", () => {
    const d = routeExecution({ platform: "web", isOnline: true, flowId: "MTN_CHECK_BALANCE", apiCapabilities: noApi });
    expect(guidedHandoff(d, null, { platform: "web", isPhone: false }).telUrl).toBeNull();
  });

  it("an unconfirmed menu path says to follow the menu, and warns when the code is from the press only", () => {
    const d = routeExecution({ platform: "ios", isOnline: false, flowId: "BANK_FID", apiCapabilities: noApi });
    const h = guidedHandoff(d, null, { platform: "ios", isPhone: true });
    expect(h.checklist).toEqual([{ kind: "dial", code: "*776#" }, { kind: "follow_menu" }]);
    expect(h.warnings).toContain("code_from_press_only");
  });

  it("a Siri Shortcut link round-trips, Twi names included, and never carries a second confirmation", () => {
    const intent = send({ recipient: { ...send().recipient, name: "Ɔkyeame Kwabena" }, spokenLanguage: "tw" });
    const link = shortcutLink("https://voice-finance-test.onrender.com/", intent);
    const back = readShortcutLink(new URL(link).searchParams.get("intent"));
    expect(back?.intent).toEqual(intent);
    expect(back?.problems).toEqual([]);
    const cashOut = readShortcutLink(new URL(shortcutLink("https://x.test/", { ...emptyIntent("ALLOW_CASH_OUT"), extraConfirmation: true })).searchParams.get("intent"));
    expect(cashOut?.intent.extraConfirmation).toBe(false);
    expect(readShortcutLink("not-base64-json")).toBeNull();
    expect(readShortcutLink(null)).toBeNull();
  });
});

describe("Open Banking", () => {
  it("is off and refuses every call until a certified bank is connected", async () => {
    const ob = new DisabledOpenBankingAdapter();
    expect(ob.enabled).toBe(false);
    await expect(ob.startConsent()).rejects.toBeInstanceOf(OpenBankingNotAvailableError);
    await expect(ob.initiatePayment()).rejects.toBeInstanceOf(OpenBankingNotAvailableError);
  });
});
