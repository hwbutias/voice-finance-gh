/** Sending planned automatic transfers (sweeps) under the rule's mandate. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pauseRule } from "../src/automation.js";
import { AutomationRepository, openDatabase, TransactionRepository, type Database } from "../src/db/index.js";
import { cedis, pesewas } from "../src/money.js";
import { calculateFee, type MockProvider } from "../src/provider/mock.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import { serve } from "../src/server/http.js";
import { createSweepRunner } from "../src/server/sweeps.js";

let db: Database;
let server: Server;
let base: string;
let providers: Record<string, MockProvider>;
const MTN_FEE = DEMO_PROVIDERS.find((p) => p.providerId === "mtn-momo")!.fee;

beforeEach(async () => {
  db = openDatabase();
  seedDemoData(db, new Date());
  const dev = createDevServer(db, (r) => (r.headers.authorization === "Bearer t" ? DEMO_USER : null));
  providers = dev.providers as Record<string, MockProvider>;
  server = await serve(dev.handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

const call = async (method: string, path: string, body?: unknown) => {
  const headers: Record<string, string> = { authorization: "Bearer t" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as any };
};
const balance = async (account: string) =>
  (await call("GET", "/balances")).body.accounts.find((a: any) => a.account_id === account).available_minor as number;
const arrives = (amount: number, account = "mtn-momo-main") => call("POST", "/dev/incoming", { account_id: account, amount_minor: amount });

async function activeRule(expiresAt = new Date(Date.now() + 86_400_000).toISOString()) {
  const created = await call("POST", "/automation/rules", {
    name: "Wallet Balance Protection",
    source_account_id: "mtn-momo-main",
    destination_account_id: "gcb-savings",
    max_balance_minor: cedis(1_000),
    daily_limit_minor: cedis(5_000),
  });
  const id = created.body.rules[0].id as string;
  await call("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: expiresAt });
  return id;
}

describe("sending planned transfers", () => {
  it("money arrives → the excess really moves to savings, as a payment authorised by the mandate", async () => {
    await activeRule();
    const gcbBefore = await balance("gcb-savings");
    const r = await arrives(cedis(4_000));
    // 1,250 + 4,000 = 5,250 → keep 1,000 → send 4,240 + fee 10.
    expect(r.body.transfers).toEqual([{ executionId: expect.any(String), transactionId: expect.any(String), status: "successful", reason: null }]);
    expect(await balance("mtn-momo-main")).toBe(cedis(1_000));
    expect(await balance("gcb-savings")).toBe(gcbBefore + cedis(4_240));

    const payment = (await call("GET", `/transactions/${r.body.transfers[0].transactionId}`)).body;
    expect(payment).toMatchObject({ status: "successful", amount_minor: cedis(4_240), fee_minor: cedis(10), recipient: { name: "GCB Savings" }, source: { account_id: "mtn-momo-main" } });
    expect(payment.history.map((h: any) => h.event)).toEqual(["start_validation", "recipient_verified", "fee_quoted", "mandate_authorised", "submitted", "provider_status"]);

    const execution = (await call("GET", "/automation/rules")).body.executions[0];
    expect(execution.transfer).toEqual({ transaction_id: payment.id, status: "successful", reason: null });
  });

  it("a resent notice and later runs never send it again", async () => {
    await activeRule();
    await arrives(cedis(4_000));
    const gcb = await balance("gcb-savings");
    const again = await call("POST", "/dev/incoming/resend-last");
    expect(again.body).toMatchObject({ duplicate: true, transfers: [] });
    await createSweepRunner({ db, providers }).run(DEMO_USER);
    expect(await balance("gcb-savings")).toBe(gcb);
    expect(new TransactionRepository(db).listByUser(DEMO_USER)).toHaveLength(1);
  });

  it("provider down: the payment waits (authorised) and is sent on the next run, once", async () => {
    await activeRule();
    providers["mtn-momo"]!.setAvailable(false);
    const r = await arrives(cedis(4_000));
    expect(r.body.transfers[0]).toMatchObject({ status: "authorised", reason: "provider_unavailable" });
    const gcb = await balance("gcb-savings");

    providers["mtn-momo"]!.setAvailable(true);
    const next = await createSweepRunner({ db, providers }).run(DEMO_USER);
    expect(next).toEqual([expect.objectContaining({ transactionId: r.body.transfers[0].transactionId, status: "successful", reason: null })]);
    expect(await balance("gcb-savings")).toBe(gcb + cedis(4_240));
    expect(await createSweepRunner({ db, providers }).run(DEMO_USER)).toEqual([]);
  });

  it("the rule was paused after planning: nothing is sent, and the reason is kept", async () => {
    await activeRule();
    const repo = new AutomationRepository(db);
    const rule = repo.load(DEMO_USER).rules[0]!;
    repo.processIncoming(DEMO_USER, { eventId: "E-1", accountId: "mtn-momo-main", amount: cedis(4_000), balanceAfter: cedis(5_250), at: new Date().toISOString() }, (a) => calculateFee(a, MTN_FEE), new Date());
    repo.update(DEMO_USER, (s) => pauseRule(s, rule.id), new Date());

    const outcomes = await createSweepRunner({ db, providers }).run(DEMO_USER);
    expect(outcomes).toEqual([expect.objectContaining({ transactionId: null, reason: "rule_not_active" })]);
    expect((await call("GET", "/automation/rules")).body.executions[0].transfer).toEqual({ transaction_id: null, status: null, reason: "rule_not_active" });
    expect(await createSweepRunner({ db, providers }).run(DEMO_USER)).toEqual([]);
  });

  it("a waiting payment is cancelled if the rule is paused before it could be sent", async () => {
    await activeRule();
    providers["mtn-momo"]!.setAvailable(false);
    const r = await arrives(cedis(4_000));
    await call("POST", "/automation/pause-all");
    providers["mtn-momo"]!.setAvailable(true);
    const gcb = await balance("gcb-savings");
    const outcomes = await createSweepRunner({ db, providers }).run(DEMO_USER);
    expect(outcomes[0]).toMatchObject({ transactionId: r.body.transfers[0].transactionId, status: "cancelled", reason: "rule_not_active" });
    expect(await balance("gcb-savings")).toBe(gcb);
  });

  it("the provider refuses (not enough money): the payment is cancelled with the reason", async () => {
    await activeRule();
    const repo = new AutomationRepository(db);
    // The engine planned from a reported balance the account no longer has.
    repo.processIncoming(DEMO_USER, { eventId: "E-2", accountId: "mtn-momo-main", amount: cedis(4_000), balanceAfter: cedis(5_250), at: new Date().toISOString() }, (a) => calculateFee(a, MTN_FEE), new Date());
    const outcomes = await createSweepRunner({ db, providers }).run(DEMO_USER);
    expect(outcomes[0]).toMatchObject({ status: "cancelled", reason: "insufficient_funds" });
  });

  it("pending at the network: shown as pending; a status check after it settles makes it successful", async () => {
    await activeRule();
    providers["mtn-momo"]!.queueOutcome("pending");
    const gcb = await balance("gcb-savings");
    const r = await arrives(cedis(4_000));
    const id = r.body.transfers[0].transactionId;
    expect(r.body.transfers[0].status).toBe("pending");
    expect(await balance("gcb-savings")).toBe(gcb);

    await call("POST", `/dev/transactions/${id}/settle/successful`);
    expect((await call("GET", `/transactions/${id}/status`)).body.status).toBe("successful");
    expect(await balance("gcb-savings")).toBe(gcb + cedis(4_240));
  });

  it("mandate ended before sending: not sent", async () => {
    await activeRule(new Date(Date.now() + 1_000).toISOString());
    const repo = new AutomationRepository(db);
    repo.processIncoming(DEMO_USER, { eventId: "E-3", accountId: "mtn-momo-main", amount: cedis(4_000), balanceAfter: cedis(5_250), at: new Date().toISOString() }, (a) => calculateFee(a, MTN_FEE), new Date());
    const later = new Date(Date.now() + 60_000);
    const outcomes = await createSweepRunner({ db, providers, now: () => later }).run(DEMO_USER);
    expect(outcomes[0]).toMatchObject({ transactionId: null, reason: "mandate_expired" });
  });

  it("two runs at once don't both send", async () => {
    await activeRule();
    const repo = new AutomationRepository(db);
    repo.processIncoming(DEMO_USER, { eventId: "E-4", accountId: "mtn-momo-main", amount: pesewas(1), balanceAfter: cedis(1_250), at: new Date().toISOString() }, (a) => calculateFee(a, MTN_FEE), new Date());
    const runner = createSweepRunner({ db, providers });
    const gcb = await balance("gcb-savings");
    const [a, b] = await Promise.all([runner.run(DEMO_USER), runner.run(DEMO_USER)]);
    expect(a.length + b.length).toBe(1);
    expect(await balance("gcb-savings")).toBe(gcb + 24_752); // 250 excess = 247.52 + fee 2.48
  });
});
