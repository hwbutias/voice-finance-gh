/**
 * "Approve each time" automation: for a provider with no standing approvals (MTN MoMo here),
 * a rule's transfer is prepared and waits for the user to confirm it and approve MTN's prompt.
 * Runs the real MTN adapter against the stand-in for MTN's documented sandbox.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { MtnMomoProvider, type MtnMomoConfig } from "../src/provider/mtn-momo.js";
import { walletPhone } from "../src/server/automation.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { createSweepRunner } from "../src/server/sweeps.js";
import { FakeMomo } from "./fake-momo.js";

let db: Database;
let handler: Handler;
let mtn: FakeMomo;
let momo: MtnMomoProvider;

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const request: ApiRequest = { method, path, query: {}, headers: { authorization: DEMO_USER, ...headers }, body };
  return (await handler(request)) as { status: number; body: any };
};

const setup = (overrides: Partial<MtnMomoConfig> = {}) => {
  db = openDatabase();
  seedDemoData(db, new Date());
  mtn = new FakeMomo();
  momo = new MtnMomoProvider({
    baseUrl: "https://sandbox.momodeveloper.mtn.com",
    targetEnvironment: "sandbox",
    currency: "EUR",
    collection: { subscriptionKey: "col-sub", apiUser: "col-user", apiKey: "col-key" },
    disbursement: { subscriptionKey: "dis-sub", apiUser: "dis-user", apiKey: "dis-key" },
    fetch: mtn.fetch,
    ...overrides,
  });
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { live: { "mtn-momo-sandbox": momo } }).handler;
};

const addMtn = async (number: string) => {
  const started = await call("POST", "/accounts/link", { provider_id: "mtn-momo-sandbox", account_number: number });
  const done = await call("POST", `/accounts/links/${started.body.link.id}/finish`);
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return done.body.account.id as string;
};

const rule = async (source: string, destination: string) => {
  const created = await call("POST", "/automation/rules", {
    name: "Keep GH₵100 in MoMo",
    source_account_id: source,
    destination_account_id: destination,
    max_balance_minor: cedis(100),
    daily_limit_minor: cedis(500),
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.rules.find((r: any) => r.source.account_id === source).id as string;
  const on = await call("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: new Date(Date.now() + 86_400_000).toISOString() });
  return { id, on };
};

/** The provider's notice that money arrived (simulated: MTN sends none for a customer's wallet). */
const arrives = (account: string, amount: number, balanceAfter: number) =>
  call("POST", "/dev/incoming", { account_id: account, amount_minor: amount, balance_after_minor: balanceAfter });

const mtnCalls = (path: string) => mtn.requests.filter((r) => r.path === path).length;

describe("approve-each-time automation (MTN MoMo, no standing approvals)", () => {
  let main: string;
  let savings: string;
  beforeEach(async () => {
    setup();
    main = await addMtn("024 400 1250");
    savings = await addMtn("024 555 0101");
  });

  it("switches on without any standing approval at MTN, and says each transfer will be approved", async () => {
    const { on } = await rule(main, savings);
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    const view = on.body.rules.find((r: any) => r.source.account_id === main);
    expect(view).toMatchObject({ status: "active", approval: "each_time", mandate: null, ends_at: expect.any(String) });
    expect(mtn.requests.filter((r) => r.path.includes("preapproval"))).toEqual([]);
  });

  it("money arrives → the transfer is only prepared: nothing is asked of MTN's prompt and nothing moves", async () => {
    await rule(main, savings);
    const r = await arrives(main, cedis(400), cedis(450));
    // 450 − 100 kept = 350 to move; MTN quotes no fee in the sandbox.
    expect(r.body.transfers).toEqual([{ executionId: expect.any(String), transactionId: expect.any(String), status: "awaiting_confirmation", reason: null }]);
    const payment = (await call("GET", `/transactions/${r.body.transfers[0].transactionId}`)).body;
    expect(payment).toMatchObject({ status: "awaiting_confirmation", amount_minor: cedis(350), fee_minor: 0, recipient: expect.objectContaining({ name: expect.any(String) }) });
    expect(payment.history.map((h: any) => h.event)).toEqual(["start_validation", "recipient_verified", "fee_quoted", "request_confirmation"]);
    expect(payment.automatic).toEqual({ rule_name: "Keep GH₵100 in MoMo", approval: "each_time" });
    expect(mtnCalls("/collection/v1_0/requesttopay")).toBe(0);
    expect(mtn.transfers.size).toBe(0);

    const notices = (await call("GET", "/notifications")).body.items;
    expect(notices[0]).toMatchObject({ kind: "rule_ready", data: expect.objectContaining({ transaction_id: payment.id, amount_minor: cedis(350), rule_name: "Keep GH₵100 in MoMo" }) });

    // Later runs never prepare it twice.
    expect(await createSweepRunner({ db, providers: { "mtn-momo-sandbox": momo } }).run(DEMO_USER)).toEqual([]);
  });

  it("the user confirms, approves MTN's prompt, and exactly that amount moves to their savings wallet, once", async () => {
    await rule(main, savings);
    const id = (await arrives(main, cedis(400), cedis(450))).body.transfers[0].transactionId as string;
    const confirmed = await call("POST", `/transactions/${id}/confirm`, { amount_minor: cedis(350), fee_minor: 0 });
    expect(confirmed.body.status).toBe("awaiting_authentication");
    const prompt = await call("POST", `/transactions/${id}/authorise`);
    expect(prompt.body.instructions).toMatch(/MTN MoMo will ask you to approve/);
    expect([...mtn.rtp.values()]).toEqual([expect.objectContaining({ amount: "350", payer: "233244001250" })]);

    const done = await call("POST", `/transactions/${id}/submit`);
    expect(done.body).toMatchObject({ status: "successful" });
    await call("POST", `/transactions/${id}/submit`);
    expect([...mtn.transfers.values()]).toEqual([expect.objectContaining({ amount: "350", payee: "233245550101" })]);

    const execution = (await call("GET", "/automation/rules")).body.executions[0];
    expect(execution.transfer).toEqual({ transaction_id: id, status: "successful", reason: null });
    const notices = (await call("GET", "/notifications")).body.items;
    // Both wallets are called "MTN MoMo (sandbox)", so each notice adds the masked number.
    const moved = notices.find((n: any) => n.kind === "rule_moved");
    expect(moved.data).toMatchObject({ account_name: expect.stringContaining("(024 ••• 1250)"), counterparty: expect.stringContaining("(024 ••• 0101)") });
    const ready = notices.find((n: any) => n.kind === "rule_ready");
    expect(ready.data).toMatchObject({ account_name: expect.stringContaining("(024 ••• 1250)"), counterparty: expect.stringContaining("(024 ••• 0101)") });
  });

  it("the user can cancel instead: nothing is asked of MTN, nothing moves, and it isn't prepared again", async () => {
    await rule(main, savings);
    const id = (await arrives(main, cedis(400), cedis(450))).body.transfers[0].transactionId as string;
    expect((await call("POST", `/transactions/${id}/cancel`)).body.status).toBe("cancelled");
    expect(await createSweepRunner({ db, providers: { "mtn-momo-sandbox": momo } }).run(DEMO_USER)).toEqual([]);
    expect(mtnCalls("/collection/v1_0/requesttopay")).toBe(0);
    expect(mtn.transfers.size).toBe(0);
  });

  it("a declined prompt fails the transfer and nothing is paid out", async () => {
    const declining = await addMtn("46733123451"); // MTN test number: always declines
    await rule(declining, savings);
    const id = (await arrives(declining, cedis(400), cedis(450))).body.transfers[0].transactionId as string;
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: cedis(350), fee_minor: 0 });
    await call("POST", `/transactions/${id}/authorise`);
    expect((await call("POST", `/transactions/${id}/submit`)).body.status).toBe("failed");
    expect(mtn.transfers.size).toBe(0);
  });

  it("can't send to a bank account (MTN only pays wallets): refused when switching on", async () => {
    const { on } = await rule(main, "gcb-savings");
    expect(on.status).toBe(422);
    expect(on.body.error).toBe("destination_not_reachable");
  });

  it("a notice for a real provider's account must say the balance (nothing is moved by the simulator)", async () => {
    const r = await call("POST", "/dev/incoming", { account_id: main, amount_minor: cedis(400) });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("balance_required");
  });
});

describe("a fee quote that ran out before the user confirmed", () => {
  it("is quoted again; the user confirms the new quote and the transfer completes", async () => {
    setup({ quoteTtlMs: 30 });
    const main = await addMtn("024 400 1250");
    const savings = await addMtn("024 555 0101");
    await rule(main, savings);
    const id = (await arrives(main, cedis(400), cedis(450))).body.transfers[0].transactionId as string;
    await new Promise((r) => setTimeout(r, 50));
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: cedis(350), fee_minor: 0 });
    const late = await call("POST", `/transactions/${id}/authorise`);
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("quote_expired");

    // The app asks for a fresh quote with the same amount (this is what it does on quote_expired).
    const fresh = await call("POST", `/transactions/${id}/change`, { amount_minor: cedis(350) });
    expect(fresh.body).toMatchObject({ status: "awaiting_confirmation", amount_minor: cedis(350), fee_minor: 0 });
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: cedis(350), fee_minor: 0 });
    expect((await call("POST", `/transactions/${id}/authorise`)).status).toBe(200);
    expect((await call("POST", `/transactions/${id}/submit`)).body.status).toBe("successful");
    expect(mtn.transfers.size).toBe(1);
  });
});

describe("walletPhone", () => {
  it("reads a wallet's number from its provider reference, and nothing else", () => {
    expect(walletPhone("233244001250")).toBe("+233244001250");
    expect(walletPhone("+233244001250")).toBe("+233244001250");
    expect(walletPhone("GCB-0012345")).toBeNull();
    expect(walletPhone("12")).toBeNull();
  });
});

describe('"Check now": the user states the balance their phone shows (MTN reports none)', () => {
  let main: string;
  let savings: string;
  beforeEach(async () => {
    setup();
    main = await addMtn("024 400 1250");
    savings = await addMtn("024 555 0101");
  });

  it("prepares the transfer for approval, sends no 'money received' notice, and moves nothing", async () => {
    const { id } = await rule(main, savings);
    const r = await call("POST", `/automation/rules/${id}/check`, { balance_minor: cedis(300) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.executions).toEqual([expect.objectContaining({ ruleId: id, status: "planned", amount: cedis(200) })]);
    expect(r.body.transfers).toEqual([expect.objectContaining({ status: "awaiting_confirmation" })]);
    const kinds = (await call("GET", "/notifications")).body.items.map((n: any) => n.kind);
    expect(kinds).toContain("rule_ready");
    expect(kinds).not.toContain("money_received");
    expect(mtnCalls("/collection/v1_0/requesttopay")).toBe(0);
    expect(mtn.transfers.size).toBe(0);

    // Checking again while that one waits would prepare a second transfer for the same money.
    const again = await call("POST", `/automation/rules/${id}/check`, { balance_minor: cedis(300) });
    expect(again).toMatchObject({ status: 409, body: { error: "transfer_waiting", transaction_id: r.body.transfers[0].transactionId } });
    // Once it's called off, checking works again.
    await call("POST", `/transactions/${r.body.transfers[0].transactionId}/cancel`);
    expect((await call("POST", `/automation/rules/${id}/check`, { balance_minor: cedis(300) })).status).toBe(200);
  });

  it("says so when there's nothing above the limit", async () => {
    const { id } = await rule(main, savings);
    const r = await call("POST", `/automation/rules/${id}/check`, { balance_minor: cedis(80) });
    expect(r.body.executions).toEqual([expect.objectContaining({ status: "skipped", reason: "nothing_to_send" })]);
    expect(r.body.transfers).toEqual([]);
  });

  it("only for a switched-on rule, with a whole, non-negative balance and nothing else", async () => {
    const { id } = await rule(main, savings);
    expect((await call("POST", `/automation/rules/${id}/check`, { balance_minor: -1 })).status).toBe(400);
    expect((await call("POST", `/automation/rules/${id}/check`, { balance_minor: 100, pin: "1234" })).status).toBe(400);
    expect((await call("POST", "/automation/rules/nope/check", { balance_minor: 100 })).status).toBe(404);
    await call("POST", `/automation/rules/${id}/pause`);
    expect((await call("POST", `/automation/rules/${id}/check`, { balance_minor: cedis(300) })).body.error).toBe("rule_not_active");
  });
});
