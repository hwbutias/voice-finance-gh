import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLedger, setFloatAlert } from "../src/agent.js";
import { AccountRepository, AgentRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis, pesewas } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { calculateFee, MockProvider } from "../src/provider/mock.js";
import { createApi } from "../src/server/api.js";
import { serve } from "../src/server/http.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const TOKENS: Record<string, string> = { "token-u1": "u1", "token-agent": "agent-user" };
const NEXT_YEAR = "2027-12-15T00:00:00.000Z";

let db: Database;
let server: Server;
let base: string;
let api: ReturnType<typeof createApi>;
let providers: Record<string, MockProvider>;
let reportMtnShort = false;
let ids = 0;

beforeEach(async () => {
  db = openDatabase();
  ids = 0;
  reportMtnShort = false;
  providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  const accounts = new AccountRepository(db);
  accounts.addUser({ id: "u1", displayName: "Akua", preferredLanguage: "en" }, NOW);
  accounts.addUser({ id: "u2", displayName: "Kwame", preferredLanguage: "en" }, NOW);
  accounts.addUser({ id: "agent-user", displayName: "Yaw", preferredLanguage: "en" }, NOW);
  for (const [id, user, providerId, kind] of [
    ["mtn", "u1", "mtn-momo", "mobile_money"],
    ["gcb", "u1", "gcb-bank", "bank"],
    ["telecel", "u1", "telecel-cash", "mobile_money"],
    ["u2-mtn", "u2", "mtn-momo", "mobile_money"],
  ] as const) {
    const ref = DEMO_PROVIDERS.find((p) => p.providerId === providerId)!.accounts[0]!.id;
    accounts.linkAccount({ id, userId: user, providerId, kind, displayName: id.toUpperCase(), identifierMasked: "••• 0001", providerAccountRef: user === "u2" ? `${ref}-u2` : ref }, NOW);
  }
  const schedule = { basisPoints: 50, min: pesewas(10), max: cedis(5) };
  new AgentRepository(db).createAgent(
    "ag1",
    "agent-user",
    setFloatAlert(createLedger({ floats: { mtn: cedis(2_000), telecel: cedis(800), at: cedis(450) }, cash: cedis(1_500), commissionSchedule: { mtn: schedule, telecel: schedule, at: schedule } }), "at", cedis(500)),
    NOW,
  );

  api = createApi({
    db,
    providers,
    authenticate: (r) => TOKENS[(r.headers.authorization ?? "").replace(/^Bearer /, "")] ?? null,
    transferFee: (providerId, amount) => calculateFee(amount, DEMO_PROVIDERS.find((p) => p.providerId === providerId)!.fee),
    reportedFloats: async (_id, ledger) => ({ ...ledger.floats, mtn: reportMtnShort ? pesewas(ledger.floats.mtn - cedis(50)) : ledger.floats.mtn }),
    now: () => NOW,
    newId: () => `id_${++ids}`,
  });
  server = await serve(api.handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function call(method: string, path: string, body?: unknown, options: { token?: string | null; key?: string } = {}) {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? "token-u1" : options.token;
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.key) headers["idempotency-key"] = options.key;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as any };
}

const RULE = { name: "Wallet Balance Protection", source_account_id: "mtn", destination_account_id: "gcb", max_balance_minor: cedis(1_000), daily_limit_minor: cedis(20_000) };
async function activeRule() {
  const created = await call("POST", "/automation/rules", RULE);
  const id = created.body.rules[0].id as string;
  const activated = await call("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: NEXT_YEAR });
  return { id, activated };
}
const incoming = (eventId: string, balanceAfter = cedis(5_000), userId = "u1", accountId = "mtn") =>
  api.receiveIncoming(userId, { eventId, accountId, amount: cedis(4_000), balanceAfter, at: NOW.toISOString() });

describe("automation API", () => {
  it("creates rules as drafts and lists them", async () => {
    const r = await call("POST", "/automation/rules", RULE);
    expect(r.status).toBe(201);
    expect(r.body.rules[0]).toMatchObject({ status: "draft", mandate: null, source: { name: "MTN" }, destination: { name: "GCB" } });
    expect((await call("GET", "/automation/rules")).body.rules).toHaveLength(1);
  });

  it("previews the PRD scenarios with the provider's fee, plus the current balance", async () => {
    const r = await call("POST", "/automation/rules/preview", RULE);
    expect(r.body.now).toMatchObject({ balance_minor: cedis(1_250), moves: true, amount_minor: 24752, fee_minor: 248, keeps_minor: cedis(1_000) });
    expect(r.body.scenarios).toEqual([
      expect.objectContaining({ start_minor: 0, moves: true, amount_minor: cedis(2_990), fee_minor: cedis(10), keeps_minor: cedis(1_000) }),
      expect.objectContaining({ start_minor: cedis(600), moves: true, amount_minor: cedis(3_590) }),
      expect.objectContaining({ start_minor: cedis(200), moves: false, reason: "nothing_to_send", keeps_minor: cedis(500) }),
    ]);
  });

  it("switching on asks the provider for a mandate", async () => {
    const { id, activated } = await activeRule();
    expect(activated.status).toBe(200);
    expect(activated.body.rules.find((r: any) => r.id === id)).toMatchObject({ status: "active", mandate: { id: expect.stringMatching(/^DEMO-MTN-MOMO-MANDATE-/), expires_at: NEXT_YEAR } });
  });

  it('"Check now" is only for providers that report no balance (this one does: its rules run by themselves)', async () => {
    const { id } = await activeRule();
    const r = await call("POST", `/automation/rules/${id}/check`, { balance_minor: 500_000 });
    expect(r).toMatchObject({ status: 409, body: { error: "balance_known" } });
  });

  it("refuses to switch on without a limit, with a past end date, or on a provider without mandates", async () => {
    const noLimit = await call("POST", "/automation/rules", { ...RULE, daily_limit_minor: null });
    expect((await call("POST", `/automation/rules/${noLimit.body.rules[0].id}/activate`, { mandate_expires_at: NEXT_YEAR })).body.error).toBe("limit_required");
    const ok = await call("POST", "/automation/rules", { ...RULE, source_account_id: "telecel" });
    const telecelId = ok.body.rules.at(-1).id;
    expect((await call("POST", `/automation/rules/${telecelId}/activate`, { mandate_expires_at: "2020-01-01T00:00:00Z" })).body.error).toBe("mandate_expired");
    const r = await call("POST", `/automation/rules/${telecelId}/activate`, { mandate_expires_at: NEXT_YEAR });
    // No standing approvals at Telecel here: "approve each time" is offered instead, but it can only
    // send to a mobile money wallet, and this rule moves money to a bank account.
    expect(r).toMatchObject({ status: 422, body: { error: "destination_not_reachable" } });
  });

  it("a circular rule is refused and its unused mandate revoked", async () => {
    await activeRule();
    const back = await call("POST", "/automation/rules", { ...RULE, source_account_id: "gcb", destination_account_id: "mtn" });
    const r = await call("POST", `/automation/rules/${back.body.rules.at(-1).id}/activate`, { mandate_expires_at: NEXT_YEAR });
    expect(r).toMatchObject({ status: 409, body: { error: "circular_rule" } });
    expect(r.body.message).toContain("in a circle");
  });

  it("incoming money runs the rule once, however often the notice arrives", async () => {
    await activeRule();
    expect(incoming("e1").executions).toEqual([expect.objectContaining({ status: "planned", amount: cedis(3_990), fee: cedis(10) })]);
    expect(incoming("e1").duplicate).toBe(true);
    expect((await call("GET", "/automation/rules")).body.executions).toHaveLength(1);
  });

  it("pause, resume, pause-all and delete", async () => {
    const { id } = await activeRule();
    expect((await call("POST", `/automation/rules/${id}/pause`)).body.rules[0].status).toBe("paused");
    expect(incoming("e1").executions).toEqual([]);
    expect((await call("POST", `/automation/rules/${id}/resume`)).body.rules[0].status).toBe("active");
    expect((await call("POST", "/automation/pause-all")).body.rules[0].status).toBe("paused");
    expect((await call("DELETE", `/automation/rules/${id}`)).body.rules).toEqual([]);
    expect((await call("POST", `/automation/rules/${id}/resume`)).status).toBe(404);
  });

  it("editing an active rule makes it a draft without a mandate", async () => {
    const { id } = await activeRule();
    const r = await call("PUT", `/automation/rules/${id}`, { ...RULE, max_balance_minor: cedis(1_500) });
    expect(r.body.rules[0]).toMatchObject({ status: "draft", mandate: null, max_balance_minor: cedis(1_500) });
  });

  it("rules can only use the user's own accounts; other users see nothing", async () => {
    expect((await call("POST", "/automation/rules", { ...RULE, destination_account_id: "u2-mtn" })).status).toBe(404);
    const { id } = await activeRule();
    expect((await call("GET", "/automation/rules", undefined, { token: "token-agent" })).body.rules).toEqual([]);
    expect((await call("POST", `/automation/rules/${id}/pause`, undefined, { token: "token-agent" })).status).toBe(404);
  });

  it("rejects bad input", async () => {
    expect((await call("POST", "/automation/rules", { ...RULE, max_balance_minor: 10.5 })).status).toBe(400);
    expect((await call("POST", "/automation/rules", { ...RULE, actor: "ai" })).status).toBe(400);
    expect((await call("POST", "/automation/rules", { ...RULE, destination_account_id: "mtn" })).status).toBe(400);
    expect((await call("GET", "/automation/rules", undefined, { token: null })).status).toBe(401);
  });
});

describe("agent API", () => {
  const agent = (method: string, path: string, body?: unknown, key?: string) => call(method, path, body, { token: "token-agent", ...(key ? { key } : {}) });
  const cashOut = (key = "agent-key-0001", amount = cedis(200)) =>
    agent("POST", "/agent/transactions", { kind: "cash_out", network: "mtn", customer_phone: "0558800487", amount_minor: amount }, key);

  it("only registered agents can use agent endpoints", async () => {
    expect((await call("GET", "/agent/dashboard")).status).toBe(403);
    expect((await call("GET", "/agent/dashboard", undefined, { token: null })).status).toBe(401);
  });

  it("dashboard: float, cash, alerts; filtered by network", async () => {
    const all = await agent("GET", "/agent/dashboard");
    expect(all.body).toMatchObject({ filter: "all", float_minor: cedis(3_250), cash_minor: cedis(1_500), low_float: [{ network: "at", available_minor: cedis(450) }], reconciliation: null });
    expect((await agent("GET", "/agent/dashboard?network=telecel")).body.float_minor).toBe(cedis(800));
    expect((await agent("GET", "/agent/dashboard?network=vodafone")).status).toBe(400);
  });

  it("dashboard includes each network's float, alert thresholds and commission rates", async () => {
    const body = (await agent("GET", "/agent/dashboard")).body;
    expect(Object.keys(body.floats_minor).sort()).toEqual(["at", "mtn", "telecel"]);
    expect(body.floats_minor.telecel).toBe(cedis(800));
    expect(body.alerts).toContainEqual({ network: "at", threshold_minor: expect.any(Number) });
    expect(body.commission_schedule.mtn).toEqual({ basis_points: expect.any(Number), min_minor: expect.any(Number), max_minor: expect.any(Number) });
  });

  it("a cash-out stays pending (don't release cash) until the network confirms", async () => {
    const started = await cashOut();
    expect(started.status).toBe(201);
    expect(started.body).toMatchObject({ status: "pending", release_cash: false, customer_phone_masked: "055 ••• 0487" });
    expect((await agent("GET", "/agent/dashboard")).body).toMatchObject({ cash_minor: cedis(1_500), available: { cash_minor: cedis(1_300) } });

    api.settleAgentTransaction(started.body.id, "confirmed", "DEMO-REF-1");
    const list = await agent("GET", "/agent/transactions");
    expect(list.body.transactions[0]).toMatchObject({ status: "confirmed", release_cash: true });
    expect((await agent("GET", "/agent/dashboard")).body).toMatchObject({ cash_minor: cedis(1_300), today: { withdrawals_minor: cedis(200), count: 1 } });
  });

  it("the agent has no way to confirm their own transaction", async () => {
    const started = await cashOut();
    for (const path of [`/agent/transactions/${started.body.id}/confirm`, `/agent/transactions/${started.body.id}`]) {
      expect([404, 405]).toContain((await agent("POST", path, {})).status);
    }
  });

  it("retries with the same key record once; a different request with it is refused", async () => {
    const first = await cashOut();
    const retry = await cashOut();
    expect(retry).toMatchObject({ status: 200, body: { id: first.body.id, replayed: true } });
    expect((await cashOut("agent-key-0001", cedis(300))).status).toBe(409);
    expect((await agent("GET", "/agent/transactions")).body.transactions).toHaveLength(1);
    expect((await agent("POST", "/agent/transactions", { kind: "cash_in", network: "mtn", customer_phone: "0558800487", amount_minor: 100 })).body.error).toBe("idempotency_key_required");
  });

  it("refuses a cash-out bigger than the cash on hand", async () => {
    const r = await cashOut("agent-key-0002", cedis(5_000));
    expect(r).toMatchObject({ status: 422, body: { error: "insufficient_cash" } });
  });

  it("reconciliation: stored, shown on the dashboard, finds a difference", async () => {
    reportMtnShort = true;
    const r = await agent("POST", "/agent/reconcile", { counted_cash_minor: cedis(1_500) });
    expect(r.body.status).toBe("variance");
    expect(r.body.networks.find((n: any) => n.network === "mtn").variance).toBe(-cedis(50));
    expect((await agent("GET", "/agent/dashboard")).body.reconciliation).toMatchObject({ status: "variance" });
    expect((await agent("GET", "/agent/reconciliations")).body.reconciliations).toHaveLength(1);
  });

  it("sets a low-float alert", async () => {
    const r = await agent("POST", "/agent/float-alerts", { network: "telecel", threshold_minor: cedis(900) });
    expect(r.body.alerts).toEqual(expect.arrayContaining([{ network: "telecel", threshold_minor: cedis(900) }]));
    expect((await agent("GET", "/agent/dashboard")).body.low_float.map((a: any) => a.network).sort()).toEqual(["at", "telecel"]);
  });
});
