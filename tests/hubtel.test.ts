/**
 * The Hubtel connection, checked against Hubtel's own example requests and replies
 * (docs/hubtel/: the documentation companion). A fake Hubtel answers with those examples;
 * the tests check what we send and what we do with each answer.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { pesewas } from "../src/money.js";
import { HubtelProvider, hubtelReference, hubtelSms, fromHubtelAmount, toHubtelAmount } from "../src/provider/hubtel.js";
import { hubtelEndedWithoutPayout, hubtelPaymentsToReview, hubtelPayoutAfterEnd, hubtelStillAwaitingApproval, hubtelUnmatchedCallbacks, recordHubtelCallback, sqliteHubtelPaymentStore } from "../src/provider/hubtel-store.js";
import { DEMO_USER, seedDemoData } from "../src/server/dev.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import type { ApiRequest } from "../src/server/http.js";
import { createLiveApi, liveProblems, liveServicesFromEnv, parseFee } from "../src/server/live.js";
import { ApiPushAdapter, HUBTEL_SEND_FLOWS, apiCapabilitiesFor } from "../src/rails/adapters/api-push.js";
import { emptyIntent } from "../src/rails/catalog.js";
import { routeExecution } from "../src/rails/router.js";

type Call = { method: string; url: string; auth: string | null; body: any };
type Answer = { status?: number; body: unknown } | "network_error";

/** A fake Hubtel: answers from a queue per route, and records every request. */
class FakeHubtel {
  calls: Call[] = [];
  routes: Array<{ match: RegExp; answers: Answer[] }> = [];
  on(match: RegExp, ...answers: Answer[]) {
    this.routes.push({ match, answers });
    return this;
  }
  fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    this.calls.push({ method: init?.method ?? "GET", url, auth: headers.Authorization ?? null, body: init?.body ? JSON.parse(String(init.body)) : null });
    const route = this.routes.find((r) => r.match.test(url));
    if (!route) throw new Error(`No fake answer for ${url}`);
    const answer = route.answers.length > 1 ? route.answers.shift()! : route.answers[0]!;
    if (answer === "network_error") throw new Error("socket hang up");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as typeof fetch;
  to(host: string) {
    return this.calls.filter((c) => c.url.startsWith(`https://${host}`));
  }
}

// ---- Hubtel's examples (from the companion), with our numbers ----
const verified = (name: string) => ({ message: "Success", responseCode: "0000", data: { isRegistered: true, name, status: "active", profile: "Subscriber" } });
const notRegistered = { message: "Success", responseCode: "0000", data: { isRegistered: false, name: null, status: null, profile: null } };
const receivePending = (ref: string, amount: number, charged = amount) => ({
  Message: "Transaction pending. Expect callback request for final state",
  ResponseCode: "0001",
  Data: { TransactionId: "a1c92e8776b0964b1b2448ba16528876", Description: "x", ClientReference: ref, Amount: amount, Charges: 0, AmountAfterCharges: amount, AmountCharged: charged, DeliveryFee: 0 },
});
const collection = (ref: string, status: "Paid" | "Unpaid" | "Refunded", amount: number) => ({
  message: "Successful",
  responseCode: "0000",
  data: { date: "2026-12-18T10:01:00Z", status, transactionId: "7fd0", externalTransactionId: "0000006824852622", paymentMethod: "mobilemoney", clientReference: ref, currencyCode: null, amount, charges: 0.02, amountAfterCharges: amount - 0.02, isFulfilled: null },
});
const sendPending = (ref: string, amount: number) => ({
  ResponseCode: "0001",
  Data: { AmountDebited: 0, TransactionId: "8a545e5c7357714b80b65f76", Description: "Your request has been accepted. We will notify you when the transaction is completed.", ClientReference: ref, ExternalTransactionId: "", Amount: amount, Charges: 0, Meta: null, RecipientName: null },
});
const sendRefused = (ref: string) => ({
  ResponseCode: "4075",
  Data: { AmountDebited: 14.0, TransactionId: "813723564a42bdb516392edf2ead5c", ClientReference: ref, Description: "Insufficient prepaid balance.", ExternalTransactionId: null, Amount: 13.5, Charges: 0.5, Meta: null, RecipientName: "233241234567" },
});
const payout = (ref: string, transactionStatus: string) => ({
  ResponseCode: "success",
  Data: { TransactionId: "09f8", networkTransactionId: "142116938399", Amount: 5, Fees: 0.01, ClientReference: ref, Channel: "mtn-gh", CustomerNumber: "233558800487", transactionStatus, CreatedAt: "2026-12-18 10:02:00" },
});

const SENDER = "233244001250";
const RECIPIENT = "233558800487";
const TX = "tx-0001";
const COLLECT = hubtelReference(TX, "collect");
const PAYOUT = hubtelReference(TX, "payout");

let hubtel: FakeHubtel;
let db: Database;
let provider: HubtelProvider;

const make = (fee = (a: number) => pesewas(Math.ceil(a / 100))) =>
  new HubtelProvider({
    apiId: "api-id",
    apiKey: "api-key",
    collectionAccount: "2020001",
    disbursementAccount: "2020002",
    publicUrl: "https://pay.example.com/",
    fee: (a) => fee(a),
    fetch: hubtel.fetch,
    now: () => new Date("2026-12-18T10:00:00Z"),
    store: sqliteHubtelPaymentStore(db),
  });

beforeEach(() => {
  hubtel = new FakeHubtel()
    .on(new RegExp(`rnv\\.hubtel\\.com/.*channel=mtn-gh&customerMsisdn=${SENDER}`), { body: verified("AKUA MENSAH") })
    .on(new RegExp(`rnv\\.hubtel\\.com/.*channel=(mtn-gh|vodafone-gh)&customerMsisdn=${RECIPIENT}`), { body: notRegistered })
    .on(new RegExp(`rnv\\.hubtel\\.com/.*channel=tigo-gh&customerMsisdn=${RECIPIENT}`), { body: verified("AMA OWUSU") });
  db = openDatabase();
  provider = make();
});

/** Quote and ask for approval: 5 cedis to the recipient, fee 0.05 → total 5.05. */
async function started() {
  hubtel.on(/rmp\.hubtel\.com/, { body: receivePending(COLLECT, 5.05) });
  const quote = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: `+${RECIPIENT}` });
  if (!quote.ok) throw new Error(quote.message);
  const auth = await provider.initiateAuthorisation({ transactionId: TX, quoteId: quote.value.quoteId });
  if (!auth.ok) throw new Error(auth.message);
  return { quote: quote.value, auth: auth.value };
}

describe("amounts", () => {
  it("turns pesewas into Hubtel's two-decimal amounts and back", () => {
    expect(toHubtelAmount(pesewas(505))).toBe(5.05);
    expect(toHubtelAmount(pesewas(4500))).toBe(45);
    expect(fromHubtelAmount(45.88)).toBe(4588);
    expect(fromHubtelAmount("0.1")).toBe(10);
    expect(fromHubtelAmount(0.001)).toBeNull();
    expect(fromHubtelAmount("abc")).toBeNull();
  });

  it("makes a ClientReference per step: unique, stable, alphanumeric, at most 36 characters", () => {
    expect(COLLECT).toMatch(/^[a-z0-9]{1,36}$/);
    expect(COLLECT).toHaveLength(35);
    expect(COLLECT).not.toBe(PAYOUT);
    expect(hubtelReference(TX, "collect")).toBe(COLLECT);
  });
});

describe("the name check (wallet verification)", () => {
  it("asks each network in turn, never guessing from the number, and gives Hubtel's registered name", async () => {
    const r = await provider.verifyRecipient({ phoneE164: `+${RECIPIENT}` });
    expect(r).toEqual({ ok: true, value: { registeredName: "AMA OWUSU", network: "AT", phoneE164: `+${RECIPIENT}` } });
    const asked = hubtel.to("rnv.hubtel.com").map((c) => new URL(c.url).searchParams.get("channel"));
    expect(asked).toEqual(["mtn-gh", "vodafone-gh", "tigo-gh"]);
    // Documented address, collection account in the path, Basic auth with the API ID and key.
    expect(hubtel.calls[0]!.url).toBe(`https://rnv.hubtel.com/v2/merchantaccount/merchants/2020001/mobilemoney/verify?channel=mtn-gh&customerMsisdn=${RECIPIENT}`);
    expect(hubtel.calls[0]!.auth).toBe(`Basic ${Buffer.from("api-id:api-key").toString("base64")}`);
  });

  it("refuses a number that isn't a registered wallet on any network (no invented name)", async () => {
    hubtel.routes.unshift({ match: /customerMsisdn=233201112222/, answers: [{ body: notRegistered }] });
    const r = await provider.verifyRecipient({ phoneE164: "+233201112222" });
    expect(r).toMatchObject({ ok: false, error: "recipient_not_found" });
  });

  it("says Hubtel couldn't be reached, rather than 'not registered', when it can't ask", async () => {
    hubtel.routes.unshift({ match: /customerMsisdn=233201113333/, answers: ["network_error"] });
    expect(await provider.verifyRecipient({ phoneE164: "+233201113333" })).toMatchObject({ ok: false, error: "provider_unavailable" });
  });

  it("links the person's own wallet after checking it, with approval on every payment", async () => {
    const link = await provider.linkAccount({ accountNumber: "024 400 1250" });
    expect(link).toMatchObject({ ok: true, value: { linkId: `hubtel:mtn-gh:${SENDER}`, ownershipOnEachPayment: true } });
    const status = await provider.linkStatus(`hubtel:mtn-gh:${SENDER}`);
    expect(status).toEqual({ ok: true, value: { linkId: `hubtel:mtn-gh:${SENDER}`, status: "approved", accountId: `mtn-gh:${SENDER}`, displayName: "MTN MoMo" } });
    expect(await provider.getBalance(`mtn-gh:${SENDER}`)).toMatchObject({ ok: false, error: "unsupported_capability" });
  });
});

describe("a payment: collect, then pay out", () => {
  it("asks the sender to approve the total with Receive Money, exactly as documented", async () => {
    const { quote, auth } = await started();
    expect(quote).toMatchObject({ amount: 500, fee: 5, total: 505 });
    const [receive] = hubtel.to("rmp.hubtel.com");
    expect(receive!.method).toBe("POST");
    expect(receive!.url).toBe("https://rmp.hubtel.com/merchantaccount/merchants/2020001/receive/mobilemoney");
    expect(receive!.body).toEqual({
      CustomerMsisdn: SENDER,
      Channel: "mtn-gh",
      Amount: 5.05,
      PrimaryCallbackUrl: "https://pay.example.com/api/hubtel/callback/receive",
      Description: "Payment to AMA OWUSU",
      ClientReference: COLLECT,
    });
    expect(auth).toMatchObject({ authorisationId: COLLECT, status: "awaiting_user_approval" });
    expect(auth.instructions).toMatch(/MTN MoMo will ask you to approve GH₵5\.05 on your phone/);
    expect(auth.instructions).not.toMatch(/demo|simulat/i);
  });

  it("asks only once: a repeat gives the same approval and sends no second prompt", async () => {
    const { quote } = await started();
    const again = await provider.initiateAuthorisation({ transactionId: TX, quoteId: quote.quoteId });
    expect(again).toMatchObject({ ok: true, value: { authorisationId: COLLECT } });
    expect(hubtel.to("rmp.hubtel.com")).toHaveLength(1);
  });

  it("waits while the collection is unpaid, and never pays out on '0001' alone", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Unpaid", 5.05) });
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: false, error: "authorisation_not_approved" });
    expect(hubtel.to("api-txnstatus.hubtel.com")[0]!.url).toBe(`https://api-txnstatus.hubtel.com/transactions/2020001/status?clientReference=${COLLECT}`);
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(0);
  });

  it("pays the recipient with Send Money only once the collection is Paid for the total", async () => {
    await started();
    hubtel
      .on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) })
      .on(/smp\.hubtel\.com/, { body: sendPending(PAYOUT, 5) })
      .on(/smrsc\.hubtel\.com/, { body: payout(PAYOUT, "success") });
    const sent = await provider.submitTransaction(TX, COLLECT);
    expect(sent).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "processing" } });
    const [send] = hubtel.to("smp.hubtel.com");
    expect(send!.url).toBe("https://smp.hubtel.com/api/merchants/2020002/send/mobilemoney");
    expect(send!.body).toEqual({
      RecipientName: "AMA OWUSU",
      RecipientMsisdn: RECIPIENT,
      Channel: "tigo-gh",
      Amount: 5,
      PrimaryCallbackURL: "https://pay.example.com/api/hubtel/callback/send",
      Description: "Voice Finance payment",
      ClientReference: PAYOUT,
    });
    // The payout status check (not the collection one) confirms it.
    expect(await provider.getTransactionStatus(PAYOUT)).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "successful" } });
    expect(hubtel.to("smrsc.hubtel.com")[0]!.url).toBe(`https://smrsc.hubtel.com/api/merchants/2020002/transactions/status?clientReference=${PAYOUT}`);
    // Asked again: never a second payout; the status check answers.
    expect(await provider.submitTransaction(TX, COLLECT)).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "successful" } });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(1);
    expect(provider.needsReview(TX)).toBeNull();
  });

  it("two taps at once make one payout", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) }).on(/smp\.hubtel\.com/, { body: sendPending(PAYOUT, 5) });
    await Promise.all([provider.submitTransaction(TX, COLLECT), provider.submitTransaction(TX, COLLECT)]);
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(1);
  });

  it("stops if Hubtel would ask the sender for a different amount, and never pays that one out", async () => {
    hubtel.on(/rmp\.hubtel\.com/, { body: receivePending(COLLECT, 5.05, 5.93) });
    const quote = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: `+${RECIPIENT}` });
    const auth = await provider.initiateAuthorisation({ transactionId: TX, quoteId: (quote as any).value.quoteId });
    expect(auth).toMatchObject({ ok: false, error: "fee_changed" });
    expect((auth as any).message).toMatch(/GH₵5\.93, not the GH₵5\.05.*Decline it/);
    // If the sender approved anyway, the money is held for the team, not paid out.
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.93) });
    expect(await provider.submitTransaction(TX, COLLECT)).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "unknown" } });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(0);
    expect(provider.needsReview(TX)).toMatch(/^amount_mismatch/);
  });

  it("never pays out when the collected amount differs from the total", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 4.0) });
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: true, value: { status: "unknown" } });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(0);
    expect(hubtelPaymentsToReview(db)).toEqual([expect.objectContaining({ transactionId: TX, reason: expect.stringMatching(/amount_mismatch/) })]);
  });

  it("a decline: the status says Unpaid, and Hubtel's callback (2001) ends it as declined, with nothing sent", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Unpaid", 5.05) });
    // Without the callback, still waiting.
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: false, error: "authorisation_not_approved" });
    recordHubtelCallback(db, "receive", { ResponseCode: "2001", Message: "failed", Data: { ClientReference: COLLECT } }, "18.202.122.131", new Date());
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: false, error: "authorisation_declined" });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(0);
  });

  it("a 2001 callback never overrides a Paid collection (the status check decides)", async () => {
    await started();
    recordHubtelCallback(db, "receive", { ResponseCode: "2001", Data: { ClientReference: COLLECT } }, "18.202.122.131", new Date());
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) }).on(/smp\.hubtel\.com/, { body: sendPending(PAYOUT, 5) });
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: true, value: { status: "processing" } });
  });

  it("the daily review finds a payment that ended in the app but that Hubtel collected anyway", async () => {
    seedDemoData(db, new Date("2026-12-18T09:00:00Z"));
    const account = (db.prepare("SELECT id FROM financial_accounts WHERE user_id = ? LIMIT 1").get(DEMO_USER) as { id: string }).id;
    db.prepare("INSERT INTO transactions (id, user_id, status, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, ?, 'cancelled', 500, ?, 'r', 'x', 'x')").run(TX, DEMO_USER, account);
    await started();
    expect(hubtelEndedWithoutPayout(db, new Date("2000-01-01"))).toEqual([TX]);
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) });
    expect(await provider.collectionState(TX)).toBe("Paid");
    // Once flagged (or paid out), it isn't listed again.
    sqliteHubtelPaymentStore(db).flag(TX, "collected_after_end");
    expect(hubtelEndedWithoutPayout(db, new Date("2000-01-01"))).toEqual([]);
  });

  it("the daily review lists payments still waiting for approval after a day, and callbacks that match no payment", async () => {
    seedDemoData(db, new Date("2026-12-18T09:00:00Z"));
    const account = (db.prepare("SELECT id FROM financial_accounts WHERE user_id = ? LIMIT 1").get(DEMO_USER) as { id: string }).id;
    db.prepare("INSERT INTO transactions (id, user_id, status, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, ?, 'awaiting_authentication', 500, ?, 'r', 'x', 'x')").run(TX, DEMO_USER, account);
    await started();
    expect(hubtelStillAwaitingApproval(db, new Date("2000-01-01"))).toEqual([]);
    expect(hubtelStillAwaitingApproval(db, new Date("2999-01-01"))).toEqual([{ transactionId: TX, since: expect.any(String) }]);

    const at = new Date("2026-12-18T10:05:00Z");
    recordHubtelCallback(db, "receive", { ResponseCode: "0000", Data: { ClientReference: COLLECT } }, "18.202.122.131", at);
    recordHubtelCallback(db, "receive", { ResponseCode: "0000", Data: { ClientReference: "vfcnotours" } }, "18.202.122.131", at);
    recordHubtelCallback(db, "send", { ResponseCode: "0000" }, "18.202.122.131", at);
    expect(hubtelUnmatchedCallbacks(db, new Date("2026-12-18T00:00:00Z"))).toEqual([
      { kind: "receive", clientReference: "vfcnotours", responseCode: "0000", receivedAt: at.toISOString() },
      { kind: "send", clientReference: null, responseCode: "0000", receivedAt: at.toISOString() },
    ]);
  });

  it("the daily review finds a payout asked of Hubtel for a payment that ended in the app (records disagree)", async () => {
    seedDemoData(db, new Date("2026-12-18T09:00:00Z"));
    const account = (db.prepare("SELECT id FROM financial_accounts WHERE user_id = ? LIMIT 1").get(DEMO_USER) as { id: string }).id;
    db.prepare("INSERT INTO transactions (id, user_id, status, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, ?, 'cancelled', 500, ?, 'r', 'x', 'x')").run(TX, DEMO_USER, account);
    await started();
    expect(hubtelPayoutAfterEnd(db)).toEqual([]);
    const store = sqliteHubtelPaymentStore(db);
    store.save({ ...store.get(TX)!, payoutRequested: true });
    expect(hubtelPayoutAfterEnd(db)).toEqual([TX]);
    expect(hubtelEndedWithoutPayout(db, new Date("2000-01-01"))).toEqual([]);
    store.flag(TX, "payout_after_end");
    expect(hubtelPayoutAfterEnd(db)).toEqual([]);
  });

  it("treats a refunded collection as declined (nothing sent)", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Refunded", 5.05) });
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: false, error: "authorisation_declined" });
  });

  it("a payout Hubtel refuses (4075) goes to the team, and is never reported as 'no money moved'", async () => {
    await started();
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) }).on(/smp\.hubtel\.com/, { body: sendRefused(PAYOUT) });
    expect(await provider.submitTransaction(TX, COLLECT)).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "unknown" } });
    expect(provider.needsReview(TX)).toBe("payout_refused: code 4075");
  });

  it("when the payout's answer is lost, it is never sent again: the status check settles it", async () => {
    await started();
    hubtel
      .on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) })
      .on(/smp\.hubtel\.com/, "network_error")
      .on(/smrsc\.hubtel\.com/, { body: payout(PAYOUT, "success") });
    expect(await provider.submitTransaction(TX, COLLECT)).toMatchObject({ ok: true, value: { status: "unknown" } });
    // A new provider object over the same database (a server restart) still won't resend.
    const restarted = make();
    expect(await restarted.submitTransaction(TX, COLLECT)).toMatchObject({ ok: true, value: { status: "successful" } });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(1);
  });

  it("a payout status other than 'success' is unclear (Hubtel doesn't list them all): flagged, never read as failed", async () => {
    await started();
    hubtel
      .on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) })
      .on(/smp\.hubtel\.com/, { body: sendPending(PAYOUT, 5) })
      .on(/smrsc\.hubtel\.com/, { body: payout(PAYOUT, "failed") });
    await provider.submitTransaction(TX, COLLECT);
    expect(await provider.getTransactionStatus(PAYOUT)).toEqual({ ok: true, value: { providerReference: PAYOUT, status: "unknown" } });
    expect(provider.needsReview(TX)).toBe("payout_unclear: failed");
  });

  it("a lost answer to Receive Money still waits for the status check (the prompt may have gone)", async () => {
    hubtel.on(/rmp\.hubtel\.com/, "network_error");
    const quote = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: `+${RECIPIENT}` });
    const auth = await provider.initiateAuthorisation({ transactionId: TX, quoteId: (quote as any).value.quoteId });
    expect(auth).toMatchObject({ ok: true, value: { authorisationId: COLLECT } });
  });

  it("explains refusals in plain words (credentials, allow-list)", async () => {
    hubtel.on(/rmp\.hubtel\.com/, { status: 403, body: null });
    const quote = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: `+${RECIPIENT}` });
    const auth = await provider.initiateAuthorisation({ transactionId: TX, quoteId: (quote as any).value.quoteId });
    expect(auth).toMatchObject({ ok: false, error: "provider_unavailable", message: expect.stringMatching(/allow-list/) });
  });

  it("only sends to mobile money numbers", async () => {
    const r = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: "", biller: { billerId: "ecg", reference: "1" } });
    expect(r).toMatchObject({ ok: false, error: "unsupported_capability" });
  });
});

describe("Hubtel SMS", () => {
  it("sends with the SMS keys, the approved sender name and the number, as documented", async () => {
    hubtel.on(/sms\.hubtel\.com/, { body: { rate: 0.0246, messageId: "fab4", status: 0, networkId: "62002", clientReference: null, statusDescription: "request submitted successfully" } });
    await hubtelSms({ clientId: "sms-id", clientSecret: "sms-secret", from: "VoiceFin", fetch: hubtel.fetch }).send("+233244001250", "Your code is 123456");
    const [call] = hubtel.to("sms.hubtel.com");
    expect(call!.url).toBe("https://sms.hubtel.com/v1/messages/send");
    expect(call!.method).toBe("POST");
    expect(call!.auth).toBe(`Basic ${Buffer.from("sms-id:sms-secret").toString("base64")}`);
    expect(call!.body).toEqual({ From: "VoiceFin", To: "233244001250", Content: "Your code is 123456" });
  });

  it("throws when Hubtel doesn't accept it, without the message in the error", async () => {
    hubtel.on(/sms\.hubtel\.com/, { body: { status: 2, statusDescription: "invalid sender" } });
    await expect(hubtelSms({ clientId: "a", clientSecret: "b", from: "VoiceFin", fetch: hubtel.fetch }).send("+233244001250", "code 654321")).rejects.toThrow(/status 2/);
    await expect(hubtelSms({ clientId: "a", clientSecret: "b", from: "VoiceFin", fetch: hubtel.fetch }).send("+233244001250", "code 654321")).rejects.not.toThrow(/654321/);
    expect(() => hubtelSms({ clientId: "a", clientSecret: "b", from: "ThisIsTooLong" })).toThrow(/11 characters/);
  });
});

describe("setting Hubtel up from the server's settings", () => {
  const FULL = {
    HUBTEL_API_ID: "i",
    HUBTEL_API_KEY: "k",
    HUBTEL_COLLECTION_ACCOUNT: "1",
    HUBTEL_DISBURSEMENT_ACCOUNT: "2",
    HUBTEL_FEE: "1%",
    HUBTEL_SMS_CLIENT_ID: "s",
    HUBTEL_SMS_CLIENT_SECRET: "t",
    HUBTEL_SMS_FROM: "VoiceFin",
    PUBLIC_URL: "https://pay.example.com",
  };

  it("connects Hubtel payments and SMS when every setting is there", async () => {
    const s = await liveServicesFromEnv(FULL);
    expect(s.sms?.name).toBe("Hubtel SMS");
    expect(Object.keys(s.providers)).toEqual(["hubtel"]);
    expect(s.problems).toEqual([]);
    expect(await s.providers.hubtel!.adapter.getCapabilities()).toMatchObject({ providerId: "hubtel", demo: false, simulatedPrompt: false });
  });

  it("reports half a set up by name (never the values), and uses none of it", async () => {
    const s = await liveServicesFromEnv({ HUBTEL_API_ID: "secret-id", HUBTEL_SMS_FROM: "VoiceFin" });
    expect(s.sms).toBeNull();
    expect(s.providers).toEqual({});
    expect(s.problems!.join("\n")).toMatch(/Hubtel SMS is half set up: missing HUBTEL_SMS_CLIENT_ID, HUBTEL_SMS_CLIENT_SECRET/);
    expect(s.problems!.join("\n")).toMatch(/Hubtel payments are half set up: missing HUBTEL_API_KEY/);
    expect(s.problems!.join("\n")).not.toMatch(/secret-id/);
    expect(liveProblems({}, s).join("\n")).toMatch(/half set up/);
  });

  it("needs a readable agreed fee", async () => {
    expect((await liveServicesFromEnv({ ...FULL, HUBTEL_FEE: "cheap" })).problems).toEqual([expect.stringMatching(/HUBTEL_FEE must be/)]);
    expect(parseFee("0")!(pesewas(500))).toBe(0);
    expect(parseFee("1%")!(pesewas(505))).toBe(6); // rounded up to the pesewa
    expect(parseFee("0.50")!(pesewas(500))).toBe(50);
    expect(parseFee("1%+0.50")!(pesewas(1000))).toBe(60);
    expect(parseFee("50%")).toBeNull();
    expect(parseFee("")).toBeNull();
  });
});

describe("Hubtel's callbacks", () => {
  const callback = (path: string, ip: string | undefined, body: unknown) => {
    const handler = createLiveApi(db, sessionAuthenticator(db), { sms: { name: "x", send: async () => {} }, providers: {} }, { env: { VF_INVITED_PHONES: "0244001250" } }).handler;
    return handler({ method: "POST", path, query: {}, headers: ip ? { "x-forwarded-for": ip } : {}, body } as ApiRequest) as Promise<{ status: number; body: any }>;
  };

  it("records a callback from Hubtel's documented address (and decides nothing from it)", async () => {
    const body = { ResponseCode: "0000", Message: "success", Data: { ClientReference: COLLECT, Amount: 5.05 } };
    expect(await callback("/hubtel/callback/receive", "18.202.122.131", body)).toEqual({ status: 200, body: { received: true } });
    const row = db.prepare("SELECT kind, client_reference, response_code, source_ip FROM hubtel_callbacks").get();
    expect(row).toEqual({ kind: "receive", client_reference: COLLECT, response_code: "0000", source_ip: "18.202.122.131" });
  });

  it("refuses callbacks from anywhere else", async () => {
    expect((await callback("/hubtel/callback/send", "203.0.113.9", { ResponseCode: "0000" })).status).toBe(403);
    expect((await callback("/hubtel/callback/send", undefined, { ResponseCode: "0000" })).status).toBe(403);
    expect(db.prepare("SELECT count(*) AS n FROM hubtel_callbacks").get()).toEqual({ n: 0 });
  });
});

describe("the connection check (npm run hubtel:check)", () => {
  it("looks up an unused reference on both accounts, read-only, and says the keys work", async () => {
    hubtel.on(/api-txnstatus\.hubtel\.com/, { status: 404, body: { message: "Transaction not found", responseCode: "4040" } });
    hubtel.on(/smrsc\.hubtel\.com/, { status: 404, body: { ResponseCode: "4040", Data: null } });
    const checks = await make().checkConnection();
    expect(checks.map((c) => [c.what, c.ok])).toEqual([["collection account", true], ["disbursement account", true]]);
    expect(hubtel.calls.every((c) => c.method === "GET" && c.body === null)).toBe(true);
    expect(hubtel.calls[0]!.url).toMatch(/^https:\/\/api-txnstatus\.hubtel\.com\/transactions\/2020001\/status\?clientReference=vfx[0-9a-f]{32}$/);
    expect(hubtel.calls[1]!.url).toMatch(/^https:\/\/smrsc\.hubtel\.com\/api\/merchants\/2020002\/transactions\/status\?clientReference=vfx[0-9a-f]{32}$/);
    expect(hubtel.calls[0]!.auth).toBe(`Basic ${Buffer.from("api-id:api-key").toString("base64")}`);
  });

  it("names the problem: wrong keys, not on the allow-list, or Hubtel unreachable", async () => {
    hubtel.on(/api-txnstatus\.hubtel\.com/, { status: 401, body: {} });
    hubtel.on(/smrsc\.hubtel\.com/, { status: 403, body: {} });
    const [collect, send] = await make().checkConnection();
    expect(collect).toMatchObject({ ok: false, detail: expect.stringMatching(/API ID and key/) });
    expect(send).toMatchObject({ ok: false, detail: expect.stringMatching(/allow-list/) });

    hubtel.routes = [];
    hubtel.on(/hubtel\.com/, "network_error");
    expect((await make().checkConnection()).every((c) => !c.ok && /Couldn't reach Hubtel/.test(c.detail))).toBe(true);
  });
});

describe("the user's reference (\"Buy food\")", () => {
  it("is in Receive Money's and Send Money's Description, before the usual words", async () => {
    hubtel.on(/rmp\.hubtel\.com/, { body: receivePending(COLLECT, 5.05) });
    const quote = await provider.quoteTransaction({ transactionId: TX, sourceAccountId: `mtn-gh:${SENDER}`, amount: pesewas(500), recipientPhoneE164: `+${RECIPIENT}`, note: "Buy food" });
    if (!quote.ok) throw new Error(quote.message);
    await provider.initiateAuthorisation({ transactionId: TX, quoteId: quote.value.quoteId });
    expect((hubtel.to("rmp.hubtel.com")[0]!.body as { Description: string }).Description).toBe("Buy food: Payment to AMA OWUSU");
    hubtel
      .on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Paid", 5.05) })
      .on(/smp\.hubtel\.com/, { body: sendPending(PAYOUT, 5) });
    await provider.submitTransaction(TX, COLLECT);
    expect((hubtel.to("smp.hubtel.com")[0]!.body as { Description: string }).Description).toBe("Buy food: Voice Finance payment");
  });
});

describe("the payment rails' API push on the real Hubtel adapter", () => {
  it("routes a send to Hubtel, checks the name, quotes, asks for approval, and pays out only once it's Paid", async () => {
    const caps = await provider.getCapabilities();
    const decision = routeExecution({ platform: "ios", isOnline: true, flowId: "MTN_SEND_OTHER_NETWORK", apiCapabilities: apiCapabilitiesFor(caps, HUBTEL_SEND_FLOWS) });
    expect(decision.rail).toBe("API_PUSH");

    const rail = new ApiPushAdapter(provider);
    const intent = { ...emptyIntent("SEND_OTHER_NETWORK"), recipient: { ...emptyIntent("SEND_OTHER_NETWORK").recipient, phone: "0558800487" }, amountGhs: 5 };
    const prepared = await rail.prepare(intent, `mtn-gh:${SENDER}`, TX);
    if (!prepared.ok) throw new Error(prepared.message);
    // The registered name and network come from Hubtel (AT here), never from the number's prefix.
    expect(prepared.value).toMatchObject({ recipientName: "AMA OWUSU", recipientNetwork: "AT", amount: 500, fee: 5, total: 505 });

    hubtel.on(/rmp\.hubtel\.com/, { body: receivePending(COLLECT, 5.05) });
    const auth = await rail.authorise(prepared.value, { recipientName: "AMA OWUSU", total: prepared.value.total }, "2026-12-18T10:00:30Z");
    if (!auth.ok) throw new Error(auth.message);
    expect(hubtel.to("rmp.hubtel.com")).toHaveLength(1);

    // Not approved yet: wait, never a payout.
    hubtel.on(/api-txnstatus\.hubtel\.com/, { body: collection(COLLECT, "Unpaid", 5.05) });
    expect(await rail.submit(prepared.value, auth.value.authorisationId)).toMatchObject({ ok: false, error: "awaiting_approval" });
    expect(hubtel.to("smp.hubtel.com")).toHaveLength(0);
  });
});
