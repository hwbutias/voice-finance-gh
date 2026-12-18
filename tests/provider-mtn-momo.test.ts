import { describe, expect, it } from "vitest";
import { cedis, pesewas } from "../src/money.js";
import { runProviderContract } from "../src/provider/contract.js";
import {
  fromMomoAmount,
  momoConfigFromEnv,
  MtnMomoProvider,
  provisionSandboxUser,
  referenceFor,
  toMomoAmount,
  type MtnMomoConfig,
} from "../src/provider/mtn-momo.js";
import { FakeMomo } from "./fake-momo.js";

const setup = (overrides: Partial<MtnMomoConfig> = {}) => {
  const mtn = new FakeMomo();
  const config: MtnMomoConfig = {
    baseUrl: "https://sandbox.momodeveloper.mtn.com",
    targetEnvironment: "sandbox",
    currency: "EUR",
    collection: { subscriptionKey: "col-sub", apiUser: "col-user", apiKey: "col-key" },
    disbursement: { subscriptionKey: "dis-sub", apiUser: "dis-user", apiKey: "dis-key" },
    fetch: mtn.fetch,
    ...overrides,
  };
  return { mtn, momo: new MtnMomoProvider(config) };
};

/** MTN's published sandbox test numbers. */
const FIXTURE = {
  sourceAccountId: "233244001250",
  knownRecipientPhone: "+233558800487",
  unknownRecipientPhone: "+46733123450",
  amount: cedis(5),
  awaitingSourceAccountId: "46733123453",
  decliningSourceAccountId: "46733123451",
  failingRecipientPhone: "+46733123450",
};

const pay = async (momo: MtnMomoProvider, id: string, to = "+233558800487", from = "233244001250") => {
  const q = await momo.quoteTransaction({ transactionId: id, sourceAccountId: from, amount: cedis(5), recipientPhoneE164: to });
  if (!q.ok) throw new Error(q.message);
  const a = await momo.initiateAuthorisation({ transactionId: id, quoteId: q.value.quoteId });
  if (!a.ok) throw new Error(a.message);
  return { quote: q.value, auth: a.value };
};

describe("MTN MoMo adapter (against a stand-in for MTN's documented sandbox)", () => {
  it("passes the provider contract, using MTN's test numbers for the outcomes", async () => {
    const { momo } = setup();
    const results = await runProviderContract(momo, FIXTURE, {
      approve: async (id) => {
        // MTN's sandbox approves on its own; wait until it has.
        for (let i = 0; i < 30 && (await momo.approvalStatus(id)) === "PENDING"; i++) await new Promise((r) => setTimeout(r, 100));
      },
      settleWithinMs: 2000,
    });
    const by = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(results.filter((r) => r.outcome === "fail")).toEqual([]);
    for (const id of ["C01", "C02", "C03", "C04", "C06", "C07", "C08", "C09", "C10", "C11", "C12", "C14"]) expect(by[id]?.outcome, id).toBe("pass");
    expect(by.C05?.outcome).toBe("not_offered"); // MTN's balance API is the business's, not the customer's
    expect(by.C15?.outcome).toBe("not_offered");
    expect(by.C13?.outcome).toBe("skip"); // the sandbox can't settle a waiting payment on request
  });

  it("collects on the sender's approval, then pays the recipient the amount (not the total), once", async () => {
    const { mtn, momo } = setup();
    const { auth } = await pay(momo, "tx-1");
    const first = await momo.submitTransaction("tx-1", auth.authorisationId);
    const again = await momo.submitTransaction("tx-1", auth.authorisationId);
    expect(first).toEqual({ ok: true, value: { providerReference: referenceFor("tx-1", "payout"), status: "successful" } });
    expect(again.ok && again.value.providerReference).toBe(referenceFor("tx-1", "payout"));
    expect(mtn.transfers.size).toBe(1);
    expect([...mtn.transfers.values()][0]).toMatchObject({ amount: "5", payee: "233558800487" });
    expect([...mtn.rtp.values()][0]).toMatchObject({ amount: "5", payer: "233244001250" });
  });

  it("simultaneous sends share one attempt", async () => {
    const { mtn, momo } = setup();
    const { auth } = await pay(momo, "tx-2");
    const all = await Promise.all([1, 2, 3].map(() => momo.submitTransaction("tx-2", auth.authorisationId)));
    expect(new Set(all.map((r) => r.ok && r.value.providerReference)).size).toBe(1);
    expect(mtn.requests.filter((r) => r.path === "/disbursement/v1_0/transfer").length).toBe(1);
  });

  it("refunds the sender when the payout fails, and only once", async () => {
    const { mtn, momo } = setup();
    const { auth, quote } = await pay(momo, "tx-3", "+46733123450");
    const r = await momo.submitTransaction("tx-3", auth.authorisationId);
    expect(r.ok && r.value.status).toBe("failed");
    await momo.getTransactionStatus(referenceFor("tx-3", "payout")); // a later status check doesn't refund again
    expect(mtn.refunds.size).toBe(1);
    expect([...mtn.refunds.values()][0]).toEqual({ status: "SUCCESSFUL", amount: toMomoAmount(quote.total), of: auth.authorisationId });
    expect(await momo.refundStatus("tx-3")).toBe("SUCCESSFUL");
  });

  it("nothing is paid out while the sender hasn't approved, or after they decline", async () => {
    const { mtn, momo } = setup();
    const waiting = await pay(momo, "tx-4", "+233558800487", "46733123453");
    expect(await momo.submitTransaction("tx-4", waiting.auth.authorisationId)).toMatchObject({ ok: false, error: "authorisation_not_approved" });
    const declined = await pay(momo, "tx-5", "+233558800487", "46733123451");
    const r = await momo.submitTransaction("tx-5", declined.auth.authorisationId);
    expect(r).toMatchObject({ ok: false, error: "authorisation_declined" });
    expect(mtn.transfers.size).toBe(0);
  });

  it("never pays out if MTN collected a different amount from the one quoted", async () => {
    const { mtn, momo } = setup();
    const { auth } = await pay(momo, "tx-6");
    mtn.collectedAmountOverride = "4";
    expect(await momo.submitTransaction("tx-6", auth.authorisationId)).toMatchObject({ ok: false, error: "invalid_request" });
    expect(mtn.transfers.size).toBe(0);
  });

  it("an approval for another payment is refused", async () => {
    const { momo } = setup();
    await pay(momo, "tx-7");
    const other = await pay(momo, "tx-8");
    expect(await momo.submitTransaction("tx-7", other.auth.authorisationId)).toMatchObject({ ok: false, error: "authorisation_not_found" });
  });

  it("looks up the registered name, and never invents one", async () => {
    const { mtn, momo } = setup();
    expect(await momo.verifyRecipient({ phoneE164: "+233558800487" })).toEqual({ ok: true, value: { registeredName: "Sand Box", network: "MTN", phoneE164: "+233558800487" } });
    expect(await momo.verifyRecipient({ phoneE164: "+46733123450" })).toMatchObject({ ok: false, error: "recipient_not_found" });
    mtn.names["233201234567"] = { given_name: " ", family_name: "" };
    expect(await momo.verifyRecipient({ phoneE164: "+233201234567" })).toMatchObject({ ok: false, error: "recipient_not_found" });
  });

  it("links an active number (Ghana formats or MTN's test numbers in the sandbox)", async () => {
    const { momo } = setup();
    const started = await momo.linkAccount({ accountNumber: "024 400 1250" });
    expect(started.ok && started.value.linkId).toBe("mtn:233244001250");
    expect(await momo.linkStatus("mtn:233244001250")).toEqual({ ok: true, value: { linkId: "mtn:233244001250", status: "approved", accountId: "233244001250", displayName: "MTN MoMo sandbox" } });
    expect((await momo.linkAccount({ accountNumber: "46733123499" })).ok).toBe(true);
    expect(await momo.linkAccount({ accountNumber: "46733123450" })).toMatchObject({ ok: false, error: "account_not_found" });
    expect(await momo.linkAccount({ accountNumber: "hello" })).toMatchObject({ ok: false, error: "account_not_found" });
    const live = setup({ targetEnvironment: "mtnghana", currency: "GHS" }).momo;
    expect(await live.linkAccount({ accountNumber: "46733123499" })).toMatchObject({ ok: false, error: "account_not_found" });
  });

  it("uses each product's own key, reuses tokens, and sends unique UUID references", async () => {
    const { mtn, momo } = setup();
    await pay(momo, "tx-9").then(({ auth }) => momo.submitTransaction("tx-9", auth.authorisationId));
    await pay(momo, "tx-10").then(({ auth }) => momo.submitTransaction("tx-10", auth.authorisationId));
    expect(mtn.tokenCalls).toBe(2); // one per product
    for (const r of mtn.requests) {
      expect(r.headers["ocp-apim-subscription-key"]).toBe(r.path.startsWith("/collection") ? "col-sub" : "dis-sub");
      expect(`${r.body}${JSON.stringify(r.headers)}`).not.toMatch(/\bpin\b|otp|password/i);
    }
    expect(referenceFor("tx-9", "collect")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(referenceFor("tx-9", "collect")).toBe(referenceFor("tx-9", "collect"));
    expect(new Set([referenceFor("tx-9", "collect"), referenceFor("tx-9", "payout"), referenceFor("tx-9", "refund"), referenceFor("tx-10", "collect")]).size).toBe(4);
  });

  it("failures are answers, not crashes", async () => {
    const { mtn, momo } = setup();
    mtn.down = true;
    expect(await momo.verifyRecipient({ phoneE164: "+233558800487" })).toMatchObject({ ok: false, error: "provider_unavailable" });
    mtn.down = false;
    const wrongKey = setup({ collection: { subscriptionKey: "nope", apiUser: "col-user", apiKey: "col-key" } }).momo;
    expect(await wrongKey.verifyRecipient({ phoneE164: "+233558800487" })).toMatchObject({ ok: false, error: "provider_unavailable" });
    expect(await momo.getTransactionStatus("not-a-reference")).toMatchObject({ ok: false, error: "transaction_not_found" });
    expect(await momo.quoteTransaction({ transactionId: "t", sourceAccountId: "233244001250", amount: cedis(5), recipientPhoneE164: "", biller: { billerId: "ecg", reference: "1" } })).toMatchObject({ ok: false, error: "unsupported_capability" });
    expect(await momo.getBalance("233244001250")).toMatchObject({ ok: false, error: "unsupported_capability" });
    expect(await momo.initiateAuthorisation({ transactionId: "t", quoteId: "nope" })).toMatchObject({ ok: false, error: "quote_not_found" });
  });

  it("an expired quote can't start an approval", async () => {
    let now = new Date("2026-12-17T10:00:00Z");
    const { momo } = setup({ now: () => now });
    const q = await momo.quoteTransaction({ transactionId: "tx-11", sourceAccountId: "233244001250", amount: cedis(5), recipientPhoneE164: "+233558800487" });
    now = new Date("2026-12-17T10:11:00Z");
    expect(await momo.initiateAuthorisation({ transactionId: "tx-11", quoteId: q.ok ? q.value.quoteId : "" })).toMatchObject({ ok: false, error: "quote_expired" });
  });
});

describe("MTN MoMo helpers", () => {
  it("converts amounts both ways", () => {
    expect(toMomoAmount(cedis(5))).toBe("5");
    expect(toMomoAmount(pesewas(550))).toBe("5.50");
    expect(toMomoAmount(pesewas(1205))).toBe("12.05");
    expect(fromMomoAmount("5")).toBe(500);
    expect(fromMomoAmount("5.5")).toBe(550);
    expect(fromMomoAmount(12.05)).toBe(1205);
    expect(fromMomoAmount("abc")).toBeNull();
  });

  it("reads its configuration from the server's environment, sandbox by default", () => {
    const env = {
      MOMO_COLLECTION_KEY: "a", MOMO_COLLECTION_USER: "b", MOMO_COLLECTION_API_KEY: "c",
      MOMO_DISBURSEMENT_KEY: "d", MOMO_DISBURSEMENT_USER: "e", MOMO_DISBURSEMENT_API_KEY: "f",
    };
    expect(momoConfigFromEnv({})).toBeNull();
    expect(momoConfigFromEnv({ ...env, MOMO_DISBURSEMENT_API_KEY: "" })).toBeNull();
    expect(momoConfigFromEnv(env)).toMatchObject({ targetEnvironment: "sandbox", currency: "EUR", baseUrl: "https://sandbox.momodeveloper.mtn.com" });
    expect(() => momoConfigFromEnv({ ...env, MOMO_CURRENCY: "GHS" })).toThrow(/EUR/);
    expect(() => momoConfigFromEnv({ ...env, MOMO_TARGET_ENV: "mtnghana" })).toThrow(/MOMO_CURRENCY/);
  });

  it("creates a sandbox API user and key with MTN's provisioning API", async () => {
    const calls: string[] = [];
    const f: typeof fetch = async (input, init) => {
      calls.push(`${init?.method} ${new URL(String(input)).pathname} ${(init?.headers as Record<string, string>)["Ocp-Apim-Subscription-Key"]}`);
      return String(input).endsWith("/apikey") ? new Response(JSON.stringify({ apiKey: "k-1" }), { status: 201 }) : new Response(null, { status: 201 });
    };
    expect(await provisionSandboxUser("sub", { fetch: f, newUuid: () => "11111111-1111-4111-8111-111111111111" })).toEqual({ apiUser: "11111111-1111-4111-8111-111111111111", apiKey: "k-1" });
    expect(calls).toEqual(["POST /v1_0/apiuser sub", "POST /v1_0/apiuser/11111111-1111-4111-8111-111111111111/apikey sub"]);
  });
});

describe("the user's reference (\"Buy food\")", () => {
  it("goes in front of MTN's payer message and payee note", async () => {
    const { mtn, momo } = setup();
    const q = await momo.quoteTransaction({ transactionId: "tx-note", sourceAccountId: "233244001250", amount: cedis(5), recipientPhoneE164: "+233558800487", note: "Buy food" });
    if (!q.ok) throw new Error(q.message);
    await momo.initiateAuthorisation({ transactionId: "tx-note", quoteId: q.value.quoteId });
    const collect = mtn.requests.find((r) => r.path.endsWith("/requesttopay"));
    expect(JSON.parse(collect!.body)).toMatchObject({ payerMessage: "Buy food: Send 5 to 233558800487" });
  });
});
