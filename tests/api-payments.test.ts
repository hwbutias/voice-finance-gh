import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, TransactionRepository, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import { serve, MAX_BODY_BYTES } from "../src/server/http.js";
import { createPaymentsApi } from "../src/server/payments.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const AMA = "0558800487"; // Ama Mensah in the demo directory
const TOKENS: Record<string, string> = { "token-u1": "u1", "token-u2": "u2" };

let db: Database;
let server: Server;
let base: string;
let providers: Record<string, MockProvider>;
let counter = 0;
let clock = NOW;
let api: ReturnType<typeof createPaymentsApi>;

beforeEach(async () => {
  db = openDatabase();
  clock = NOW;
  providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  const accounts = new AccountRepository(db);
  accounts.addUser({ id: "u1", displayName: "Akua", preferredLanguage: "en" }, NOW);
  accounts.addUser({ id: "u2", displayName: "Kwame", preferredLanguage: "en" }, NOW);
  const link = (id: string, userId: string, providerId: string, ref: string) =>
    accounts.linkAccount({ id, userId, providerId, kind: "mobile_money", displayName: id, identifierMasked: "020 ••• 4321", providerAccountRef: ref }, NOW);
  link("acc-telecel", "u1", "telecel-cash", "telecel-cash-main"); // GH₵600
  link("acc-at", "u1", "at-money", "at-money-main"); // GH₵0
  link("acc-u2", "u2", "mtn-momo", "mtn-momo-main");

  api = createPaymentsApi({
    db,
    providers,
    authenticate: (r) => TOKENS[(r.headers.authorization ?? "").replace(/^Bearer /, "")] ?? null,
    now: () => clock,
    newId: () => `tx_${++counter}`,
  });
  server = await serve(api, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

type Options = { token?: string | null; body?: unknown; key?: string; raw?: string; contentType?: string };
async function call(method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? "token-u1" : options.token;
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.key) headers["idempotency-key"] = options.key;
  let body: string | undefined;
  if (options.raw !== undefined || options.body !== undefined) {
    headers["content-type"] = options.contentType ?? "application/json";
    body = options.raw ?? JSON.stringify(options.body);
  }
  const res = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body }) });
  return { status: res.status, body: (await res.json()) as any, text: "" };
}

const prepare = (overrides: Record<string, unknown> = {}, key = "key-00000001", token?: string) =>
  call("POST", "/transactions/prepare", { key, ...(token ? { token } : {}), body: { source_account_id: "acc-telecel", recipient_phone: AMA, amount_minor: cedis(100), ...overrides } });

const authorisationId = (id: string) => new TransactionRepository(db).getContext(id)!.authorisationId!;
const telecelBalance = async () => {
  const r = await providers["telecel-cash"]!.getBalance("telecel-cash-main");
  return r.ok ? r.value.available : null;
};

/** Prepare → confirm → authorise. Returns the transaction ID. */
async function readyToSubmit(key = "key-ready-0001") {
  const p = await prepare({}, key);
  await call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor } });
  await call("POST", `/transactions/${p.body.id}/authorise`);
  return p.body.id as string;
}

describe("sign-in", () => {
  it("every endpoint needs a signed-in user", async () => {
    expect((await call("GET", "/accounts", { token: null })).status).toBe(401);
    expect((await call("GET", "/transactions", { token: "made-up" })).status).toBe(401);
    expect((await prepare({}, "key-00000001", "nope")).status).toBe(401);
  });

  it("lists only the user's accounts, masked", async () => {
    const r = await call("GET", "/accounts");
    expect(r.body.accounts.map((a: any) => a.id).sort()).toEqual(["acc-at", "acc-telecel"]);
    expect(r.body.accounts[0].masked).toBe("020 ••• 4321");
  });
});

describe("checking a number", () => {
  it("returns the registered name and network, masked number", async () => {
    const r = await call("POST", "/recipients/verify", { body: { source_account_id: "acc-telecel", phone: "0201234567" } });
    expect(r.body).toEqual({ name: "Ama Boateng", network: "Telecel", phone_masked: "020 ••• 4567" });
    expect((await call("POST", "/recipients/verify", { body: { source_account_id: "acc-telecel", phone: "0599999999" } })).status).toBe(422);
    expect((await call("POST", "/recipients/verify", { body: { source_account_id: "acc-u2", phone: AMA } })).status).toBe(404);
  });
});

describe("a payment from start to finish", () => {
  it("prepare verifies the recipient, quotes the fee and asks to confirm", async () => {
    const r = await prepare();
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      status: "awaiting_confirmation",
      amount_minor: cedis(100),
      fee_minor: cedis(1),
      total_minor: cedis(101),
      recipient: { name: "Ama Mensah", network: "MTN", phone_masked: "055 ••• 0487" },
      next_step: "confirm",
    });
  });

  it("confirm → authorise → (user approves on the provider) → submit", async () => {
    const p = await prepare();
    const confirmed = await call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: cedis(100), fee_minor: cedis(1) } });
    expect(confirmed.body).toMatchObject({ status: "awaiting_authentication", next_step: "authorise" });

    const auth = await call("POST", `/transactions/${p.body.id}/authorise`);
    expect(auth.body.instructions).toContain("never asks for your PIN");
    expect(auth.body.next_step).toBe("approve_on_provider_prompt_then_submit");

    const early = await call("POST", `/transactions/${p.body.id}/submit`);
    expect(early.status).toBe(202);
    expect(early.body).toMatchObject({ waiting_for_approval: true, status: "awaiting_authentication" });

    providers["telecel-cash"]!.approveAuthorisation(authorisationId(p.body.id));
    const done = await call("POST", `/transactions/${p.body.id}/submit`);
    expect(done.body).toMatchObject({ status: "successful", provider_reference: expect.stringMatching(/^DEMO-TELECEL-CASH-REF-/) });
    expect(done.body.history.map((h: any) => h.to)).toEqual([
      "validating", "recipient_verified", "recipient_verified", "awaiting_confirmation", "awaiting_authentication", "authorised", "submitted", "successful",
    ]);
    expect(await telecelBalance()).toBe(cedis(600 - 101));
  });

  it("the user declining on the provider's prompt fails the payment; nothing is debited", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.declineAuthorisation(authorisationId(id));
    const r = await call("POST", `/transactions/${id}/submit`);
    expect(r.body).toMatchObject({ status: "failed", retry_safe: true });
    expect(await telecelBalance()).toBe(cedis(600));
  });

  it("submitting twice never debits twice", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    const [a, b] = await Promise.all([call("POST", `/transactions/${id}/submit`), call("POST", `/transactions/${id}/submit`)]);
    expect([a.body.status, b.body.status]).toEqual(["successful", "successful"]);
    expect((await call("POST", `/transactions/${id}/submit`)).body.status).toBe("successful");
    expect(await telecelBalance()).toBe(cedis(499));
  });

  it("a delayed payment: pending, then the status check picks up the result", async () => {
    providers["telecel-cash"]!.queueOutcome("pending");
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    const submitted = await call("POST", `/transactions/${id}/submit`);
    expect(submitted.body).toMatchObject({ status: "pending", next_step: "check_status", retry_safe: false });

    expect((await call("GET", `/transactions/${id}/status`)).body.status).toBe("pending");
    providers["telecel-cash"]!.settle(submitted.body.provider_reference, "successful");
    expect((await call("GET", `/transactions/${id}/status`)).body.status).toBe("successful");
    expect(new TransactionRepository(db).callbacks(id).map((c) => `${c.channel}:${c.status}`)).toEqual([
      "submit_response:pending",
      "status_query:pending",
      "status_query:successful",
    ]);
  });
});

describe("changing and confirming", () => {
  it("confirm must repeat the amount and fee the user saw", async () => {
    const p = await prepare();
    const wrong = await call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: cedis(100), fee_minor: 0 } });
    expect(wrong.status).toBe(409);
    expect(wrong.body.error).toBe("details_changed");
    expect((await call("POST", `/transactions/${p.body.id}/confirm`, { body: {} })).status).toBe(400);
  });

  it("changing the amount gets a new fee and needs a new confirmation", async () => {
    const p = await prepare();
    await call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: cedis(100), fee_minor: cedis(1) } });
    const changed = await call("POST", `/transactions/${p.body.id}/change`, { body: { amount_minor: cedis(200) } });
    expect(changed.body).toMatchObject({ status: "awaiting_confirmation", amount_minor: cedis(200), fee_minor: cedis(2), confirmed: false });
    // The old confirmation doesn't carry over.
    expect((await call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: cedis(100), fee_minor: cedis(1) } })).status).toBe(409);
  });

  it("details can't change after approval starts being submitted", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    await call("POST", `/transactions/${id}/submit`);
    const r = await call("POST", `/transactions/${id}/change`, { body: { amount_minor: cedis(5) } });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("details_locked");
  });

  it("cancel works before sending, not after", async () => {
    const p = await prepare();
    expect((await call("POST", `/transactions/${p.body.id}/cancel`)).body.status).toBe("cancelled");
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    await call("POST", `/transactions/${id}/submit`);
    expect((await call("POST", `/transactions/${id}/cancel`)).status).toBe(409);
  });
});

describe("provider problems", () => {
  it("an unknown number: 422, the payment goes back to draft, fix it and carry on", async () => {
    const r = await prepare({ recipient_phone: "0599999999" });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: "recipient_not_found", transaction: { status: "draft", next_step: "change_details" } });
    const fixed = await call("POST", `/transactions/${r.body.transaction.id}/change`, { body: { recipient_phone: AMA } });
    expect(fixed.body).toMatchObject({ status: "awaiting_confirmation", recipient: { name: "Ama Mensah" } });
  });

  it("too little money: 422 at the quote, nothing sent", async () => {
    const r = await prepare({ source_account_id: "acc-at" }, "key-at-0001");
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: "insufficient_funds", transaction: { status: "recipient_verified", next_step: "change_details" } });
  });

  it("provider down: 503, nothing sent, the payment stays editable", async () => {
    providers["telecel-cash"]!.setAvailable(false);
    const r = await prepare();
    expect(r.status).toBe(503);
    expect(r.body.transaction.status).toBe("draft");
    providers["telecel-cash"]!.setAvailable(true);
    expect((await call("POST", `/transactions/${r.body.transaction.id}/change`, { body: { amount_minor: cedis(100) } })).body.status).toBe("awaiting_confirmation");
  });
});

describe("retries, privacy and bad requests", () => {
  it("the same Idempotency-Key returns the same payment; a different payment with it is refused", async () => {
    const first = await prepare();
    const retry = await prepare();
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ id: first.body.id, replayed: true });
    expect((await prepare({ amount_minor: cedis(5) })).status).toBe(409);
    expect((await call("GET", "/transactions")).body.transactions).toHaveLength(1);
  });

  it("prepare needs an Idempotency-Key", async () => {
    const r = await call("POST", "/transactions/prepare", { body: { source_account_id: "acc-telecel", recipient_phone: AMA, amount_minor: 100 } });
    expect(r.body.error).toBe("idempotency_key_required");
  });

  it("another user's payment or account reads as not found", async () => {
    const p = await prepare();
    expect((await call("GET", `/transactions/${p.body.id}`, { token: "token-u2" })).status).toBe(404);
    expect((await call("POST", `/transactions/${p.body.id}/cancel`, { token: "token-u2" })).status).toBe(404);
    expect((await prepare({ source_account_id: "acc-u2" })).status).toBe(404);
    expect((await call("GET", "/transactions", { token: "token-u2" })).body.transactions).toEqual([]);
  });

  it.each([
    ["a decimal amount", { amount_minor: 10.5 }],
    ["an amount as text", { amount_minor: "100" }],
    ["a zero amount", { amount_minor: 0 }],
    ["an extra field such as a PIN", { pin: "1234" }],
  ])("rejects %s", async (_name, overrides) => {
    const r = await prepare(overrides);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("invalid_request");
  });

  it("rejects a bad phone number, bad JSON, the wrong content type and huge bodies", async () => {
    expect((await prepare({ recipient_phone: "12345" })).body.error).toBe("invalid_phone");
    expect((await call("POST", "/transactions/prepare", { key: "key-00000009", raw: "{not json" })).status).toBe(400);
    expect((await call("POST", "/transactions/prepare", { key: "key-00000009", raw: "{}", contentType: "text/plain" })).status).toBe(400);
    expect((await call("POST", "/transactions/prepare", { key: "key-00000009", raw: JSON.stringify({ x: "a".repeat(MAX_BODY_BYTES) }) })).status).toBe(413);
    expect((await call("POST", "/transactions/x/authorise", { body: { otp: "123456" } })).status).toBe(400);
  });

  it("never returns full phone numbers", async () => {
    const p = await prepare();
    const all = JSON.stringify([p.body, (await call("GET", "/transactions")).body]);
    expect(all).not.toContain("558800487");
    expect(all).toContain("055 ••• 0487");
  });

  it("unknown paths are 404, wrong methods 405", async () => {
    expect((await call("GET", "/nope")).status).toBe(404);
    expect((await call("DELETE", "/transactions")).status).toBe(405);
  });
});

describe("balances", () => {
  it("each account's balance from its provider, with the total", async () => {
    const r = await call("GET", "/balances");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total_minor: cedis(600), complete: true, unavailable: [] });
    expect(r.body.accounts.map((a: any) => [a.account_id, a.available_minor])).toEqual([
      ["acc-at", 0],
      ["acc-telecel", cedis(600)],
    ]);
  });

  it("a provider that doesn't answer makes the total partial, never silently complete", async () => {
    providers["at-money"]!.setAvailable(false);
    const r = await call("GET", "/balances");
    expect(r.body).toMatchObject({ total_minor: cedis(600), complete: false, unavailable: ["acc-at"] });
    expect(r.body.accounts.find((a: any) => a.account_id === "acc-at")).toMatchObject({ status: "unavailable", reason: "provider_unavailable" });
  });

  it("only the signed-in user's accounts", async () => {
    const r = await call("GET", "/balances", { token: "token-u2" });
    expect(r.body.accounts.map((a: any) => a.account_id)).toEqual(["acc-u2"]);
    expect((await call("GET", "/balances", { token: null })).status).toBe(401);
  });
});

describe("POST /payments/routes (ROUTE-001)", () => {
  it("quotes every account and returns them best first, without preparing anything", async () => {
    const r = await call("POST", "/payments/routes", { body: { recipient_phone: AMA, amount_minor: cedis(100) } });
    expect(r.status).toBe(200);
    expect(r.body.routes).toEqual([
      { account_id: "acc-telecel", name: "acc-telecel", available_minor: cedis(600), fee_minor: cedis(1), total_minor: cedis(101), arrival: "instant", status: "ok", is_default: false, recommended: true },
      { account_id: "acc-at", name: "acc-at", available_minor: 0, fee_minor: null, total_minor: null, arrival: null, status: "insufficient", is_default: false, recommended: false },
    ]);
    expect(new TransactionRepository(db).listByUser("u1")).toEqual([]);
  });
  it("says when a provider can't be reached, and checks the input", async () => {
    providers["telecel-cash"]!.setAvailable(false);
    const r = await call("POST", "/payments/routes", { body: { recipient_phone: AMA, amount_minor: cedis(100) } });
    expect(r.body.routes.map((x: any) => [x.account_id, x.status, x.recommended])).toEqual([["acc-at", "insufficient", false], ["acc-telecel", "unavailable", false]]);
    expect((await call("POST", "/payments/routes", { body: { amount_minor: cedis(1) } })).status).toBe(400);
    expect((await call("POST", "/payments/routes", { body: { recipient_phone: "123", amount_minor: cedis(1) } })).status).toBe(400);
    expect((await call("POST", "/payments/routes", { token: null, body: { recipient_phone: AMA, amount_minor: cedis(1) } })).status).toBe(401);
  });
});

describe("scam warnings (FRAUD-001)", () => {
  const confirm = (p: any, extra: Record<string, unknown> = {}) =>
    call("POST", `/transactions/${p.body.id}/confirm`, { body: { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor, ...extra } });

  it("a first payment to someone gets a caution, kept as a record, and confirms as usual", async () => {
    const p = await prepare();
    expect(p.body.risk).toEqual({ level: "caution", signals: [{ code: "new_recipient" }], acknowledged: false });
    expect((await confirm(p)).status).toBe(200);
  });
  it("a high-risk payment can't be confirmed until the user says they checked; the words never reach the server", async () => {
    const p = await prepare({ risk_hints: { scam: "refund_mistake", name_mismatch: false } }, "key-risk-0001");
    expect(p.body.risk).toMatchObject({ level: "high", signals: [{ code: "scam_words", pattern: "refund_mistake" }, { code: "new_recipient" }] });
    const refused = await confirm(p);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("risk_acknowledgement_required");
    const ok = await confirm(p, { risk_acknowledged: true });
    expect(ok.status).toBe(200);
    expect(ok.body.risk.acknowledged).toBe(true);
    expect((await prepare({ risk_hints: { scam: "made_up", name_mismatch: false } }, "key-risk-0002")).status).toBe(400);
  });
  it("changing the amount checks again and keeps the scam warning", async () => {
    const p = await prepare({ amount_minor: cedis(50), risk_hints: { scam: "prize", name_mismatch: false } }, "key-risk-0003");
    const confirmed = await confirm(p, { risk_acknowledged: true });
    expect(confirmed.body.risk.acknowledged).toBe(true);
    const changed = await call("POST", `/transactions/${p.body.id}/change`, { body: { amount_minor: cedis(60) } });
    // A new check: the scam warning carries over, and the earlier "I've checked" doesn't.
    expect(changed.body.risk).toEqual({ level: "high", signals: [{ code: "scam_words", pattern: "prize" }, { code: "new_recipient" }], acknowledged: false });
    expect((await confirm(changed)).body.error).toBe("risk_acknowledgement_required");
  });
  it("reporting a scam stops an unsent payment and keeps the report", async () => {
    const p = await prepare({}, "key-risk-0004");
    const r = await call("POST", `/transactions/${p.body.id}/report-scam`, { body: { reason: "pressured" } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ stopped: true, report: { reason: "pressured", status: "open" }, transaction: { status: "cancelled" } });
    expect((await call("GET", "/fraud/reports")).body.reports).toEqual([expect.objectContaining({ transaction_id: p.body.id, reason: "pressured" })]);
    expect((await call("GET", "/fraud/reports", { token: "token-u2" })).body.reports).toEqual([]);
    expect((await call("POST", `/transactions/${p.body.id}/report-scam`, { token: "token-u2", body: { reason: "other" } })).status).toBe(404);
  });
});

describe("the server finishes approved payments itself (reconcileApprovals)", () => {
  const later = (minutes: number) => (clock = new Date(NOW.getTime() + minutes * 60_000));
  const status = (id: string) => new TransactionRepository(db).get(id)!.transaction.status;
  const window = { olderThanMs: 5 * 60_000, notOlderThanMs: 24 * 3600_000 };

  it("a payment approved on the phone is sent even if the app was closed, after five minutes, once", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    later(1);
    expect(await api.reconcileApprovals(window)).toEqual({ checked: 0, results: [] });
    later(6);
    expect(await api.reconcileApprovals(window)).toEqual({ checked: 1, results: [{ id, status: "successful" }] });
    expect(await telecelBalance()).toBe(cedis(600 - 101));
    // Nothing waits any more: a second run checks nothing and sends nothing.
    expect((await api.reconcileApprovals(window)).checked).toBe(0);
    expect(await telecelBalance()).toBe(cedis(600 - 101));
  });

  it("not approved yet: it keeps waiting, nothing is sent", async () => {
    const id = await readyToSubmit();
    later(6);
    expect(await api.reconcileApprovals(window)).toEqual({ checked: 1, results: [{ id, status: "awaiting_authentication" }] });
    expect(await telecelBalance()).toBe(cedis(600));
  });

  it("declined on the phone: it ends as failed, nothing is sent", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.declineAuthorisation(authorisationId(id));
    later(6);
    await api.reconcileApprovals(window);
    expect(status(id)).toBe("failed");
    expect(await telecelBalance()).toBe(cedis(600));
  });

  it("one payment can be checked at once (a provider callback hinted it changed)", async () => {
    const id = await readyToSubmit();
    providers["telecel-cash"]!.approveAuthorisation(authorisationId(id));
    expect(await api.reconcileApprovals({ transactionId: id })).toEqual({ checked: 1, results: [{ id, status: "successful" }] });
  });

  it("leaves payments older than a day to the daily review, and ignores ones not yet sent for approval", async () => {
    const old = await readyToSubmit("key-old-000001");
    const p = await prepare({}, "key-unconfirmed-1");
    later(25 * 60);
    expect((await api.reconcileApprovals(window)).checked).toBe(0);
    expect(status(old)).toBe("awaiting_authentication");
    expect(status(p.body.id)).not.toBe("successful");
  });
});

describe("a payment being sent can't be marked cancelled at the same moment", () => {
  it("cancel and scam report wait for the send: the payment ends as sent, the report is kept", async () => {
    const id = await readyToSubmit();
    const mock = providers["telecel-cash"]!;
    mock.approveAuthorisation(authorisationId(id));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = mock.submitTransaction.bind(mock);
    mock.submitTransaction = async (...args) => {
      await gate;
      return real(...args);
    };
    const sending = api.reconcileApprovals({ transactionId: id });
    await new Promise((r) => setTimeout(r, 10));

    const cancel = await call("POST", `/transactions/${id}/cancel`);
    expect(cancel).toMatchObject({ status: 409, body: { error: "in_progress" } });
    const scam = await call("POST", `/transactions/${id}/report-scam`, { body: { reason: "pressured" } });
    expect(scam.status).toBe(201);
    expect(scam.body.stopped).toBe(false);

    release();
    expect(await sending).toEqual({ checked: 1, results: [{ id, status: "successful" }] });
    expect(await telecelBalance()).toBe(cedis(600 - 101));
  });
});

describe("a payment's reference (\"Buy food\")", () => {
  it("is kept with the payment and shown back; plain words only, never a long number", async () => {
    const ok = await call("POST", "/transactions/prepare", { key: "key-note-0001", body: { source_account_id: "acc-telecel", recipient_phone: AMA, amount_minor: cedis(10), note: "Buy food" } });
    expect(ok.status).toBe(201);
    expect(ok.body.note).toBe("Buy food");
    const none = await call("POST", "/transactions/prepare", { key: "key-note-0002", body: { source_account_id: "acc-telecel", recipient_phone: AMA, amount_minor: cedis(10) } });
    expect(none.body.note).toBeNull();
    for (const note of ["PIN 123456", "x".repeat(41), "<script>", ""]) {
      const bad = await call("POST", "/transactions/prepare", { key: `key-note-${note.length}-${note.charCodeAt(0) || 0}`, body: { source_account_id: "acc-telecel", recipient_phone: AMA, amount_minor: cedis(10), note } });
      expect(bad.status, note).toBe(400);
    }
  });
});
