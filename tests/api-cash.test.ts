import { beforeEach, describe, expect, it } from "vitest";
import { checkCash, customerReference, parseCashRecipient, verifyAgent } from "../src/cash.js";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { pesewas } from "../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path: path.split("?")[0]!, query: path.includes("?") ? Object.fromEntries(new URLSearchParams(path.split("?")[1])) : {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as {
    status: number;
    body: any;
  };
const cash = (body: Record<string, unknown>) => call("POST", "/cash/prepare", { account_id: "mtn-momo-main", agent_code: "482913", ...body }, { "idempotency-key": `cash-key-${String(++keys).padStart(4, "0")}` });
const balance = async (accountId: string) => ((await call("GET", "/balances")).body.accounts as any[]).find((a) => a.account_id === accountId).available_minor as number;

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("agent checks (CASH-02, CASH-05)", () => {
  it("knows authorised agents, refuses suspended or unknown ones, and checks network, amount and cash on hand", () => {
    expect(verifyAgent("482 913")).toMatchObject({ ok: true, value: { name: "Adom Mobile Money Centre" } });
    expect(verifyAgent("902117")).toMatchObject({ ok: false, error: "agent_not_authorised" });
    expect(verifyAgent("000000")).toMatchObject({ ok: false, error: "unknown_agent" });
    expect(checkCash({ kind: "cash_out", agentCode: "330918", providerId: "mtn-momo", amount: pesewas(5000) })).toMatchObject({ ok: false, error: "agent_wrong_network" });
    expect(checkCash({ kind: "cash_out", agentCode: "482913", providerId: "gcb-bank", amount: pesewas(5000) })).toMatchObject({ ok: false, error: "not_a_wallet" });
    expect(checkCash({ kind: "cash_out", agentCode: "274650", providerId: "mtn-momo", amount: pesewas(20_000) })).toMatchObject({ ok: false, error: "agent_low_cash" });
    // Low cash only matters when the agent pays out.
    expect(checkCash({ kind: "cash_in", agentCode: "274650", providerId: "mtn-momo", amount: pesewas(20_000) }).ok).toBe(true);
    expect(checkCash({ kind: "cash_in", agentCode: "482913", providerId: "mtn-momo", amount: pesewas(50) })).toMatchObject({ ok: false, error: "amount_out_of_range" });
    expect(parseCashRecipient("cash:cash_out:482913")).toEqual({ kind: "cash_out", agentCode: "482913" });
    expect(customerReference("cash_out", "tx_abc123def456")).toBe("CO-DEF456");
  });

  it("lists authorised agents for a network and verifies a code", async () => {
    const mtn = await call("GET", "/cash/agents?network=mtn");
    expect(mtn.body.agents.map((a: any) => a.code)).toEqual(["482913", "517204", "274650"]);
    expect(mtn.body.agents.every((a: any) => a.demo)).toBe(true);
    expect((await call("POST", "/cash/agents/verify", { agent_code: "517204" })).body).toMatchObject({ name: "Nana Yaa Ventures", area: "Kejetia, Kumasi", authorised: true });
    const suspended = await call("POST", "/cash/agents/verify", { agent_code: "902117" });
    expect([suspended.status, suspended.body.error]).toEqual([422, "agent_not_authorised"]);
    expect((await call("GET", "/cash/agents", undefined, {}, null)).status).toBe(401);
  });
});

describe("cash-out (CASH-01, 03, 04, 06)", () => {
  it("fee shown first, approved on the provider's prompt, and cash released only after the provider confirms", async () => {
    const before = await balance("mtn-momo-main");
    const prepared = await cash({ kind: "cash_out", amount_minor: 10_000 });
    expect(prepared.status).toBe(201);
    expect(prepared.body).toMatchObject({
      status: "awaiting_confirmation",
      amount_minor: 10_000,
      recipient: { name: "Adom Mobile Money Centre", network: "MTN MoMo" },
      cash: { kind: "cash_out", agent_code: "482913", agent_area: "Madina Market, Accra", customer_reference: expect.stringMatching(/^CO-[A-Z0-9]{6}$/), release_cash: false },
    });
    const id = prepared.body.id;
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: 10_000, fee_minor: prepared.body.fee_minor });
    await call("POST", `/transactions/${id}/authorise`);
    expect((await call("POST", `/transactions/${id}/submit`)).body.cash.release_cash).toBe(false);
    await call("POST", `/dev/transactions/${id}/approve`);
    await call("POST", `/dev/transactions/${id}/next-outcome`, { outcome: "pending" });
    const pending = await call("POST", `/transactions/${id}/submit`);
    expect(pending.body).toMatchObject({ status: "pending", cash: { release_cash: false } });
    await call("POST", `/dev/transactions/${id}/settle/successful`);
    const done = await call("GET", `/transactions/${id}/status`);
    expect(done.body).toMatchObject({ status: "successful", cash: { release_cash: true }, receipt: { number: expect.any(String) } });
    expect(await balance("mtn-momo-main")).toBe(before - 10_000 - prepared.body.fee_minor);

    const receipt = (await call("GET", `/transactions/${id}/receipt`)).body;
    expect(receipt).toMatchObject({ kind: "cash_out", to: { name: "Adom Mobile Money Centre", via: "MTN MoMo" }, cash: { agent_code: "482913", customer_reference: prepared.body.cash.customer_reference } });
  });

  it("refuses the wrong network, a bank account, too much for the agent, and changing the agent", async () => {
    expect((await cash({ kind: "cash_out", agent_code: "330918", amount_minor: 5000 })).body.error).toBe("agent_wrong_network");
    expect((await cash({ kind: "cash_out", account_id: "gcb-savings", amount_minor: 5000 })).body.error).toBe("not_a_wallet");
    expect((await cash({ kind: "cash_out", agent_code: "274650", amount_minor: 20_000 })).body.error).toBe("agent_low_cash");
    expect((await cash({ kind: "cash_out", agent_code: "902117", amount_minor: 5000 })).body.error).toBe("agent_not_authorised");
    expect((await cash({ kind: "cash_out", agent_code: "123456", amount_minor: 5000 })).body.error).toBe("unknown_agent");
    const ok = await cash({ kind: "cash_out", amount_minor: 5000 });
    expect((await call("POST", `/transactions/${ok.body.id}/change`, { recipient_phone: "0244123456" })).body.error).toBe("cash_agent_fixed");
    expect((await call("POST", `/transactions/${ok.body.id}/change`, { amount_minor: 7000 })).body).toMatchObject({ status: "awaiting_confirmation", amount_minor: 7000 });
  });

  it("a failed cash-out is refunded and never says to release cash", async () => {
    const before = await balance("mtn-momo-main");
    const p = await cash({ kind: "cash_out", amount_minor: 5000 });
    await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: 5000, fee_minor: p.body.fee_minor });
    await call("POST", `/transactions/${p.body.id}/authorise`);
    await call("POST", `/dev/transactions/${p.body.id}/approve`);
    await call("POST", `/dev/transactions/${p.body.id}/next-outcome`, { outcome: "failed" });
    const failed = await call("POST", `/transactions/${p.body.id}/submit`);
    expect(failed.body).toMatchObject({ status: "failed", cash: { release_cash: false }, receipt: null });
    expect(await balance("mtn-momo-main")).toBe(before);
  });
});

describe("cash-in (deposit)", () => {
  it("no fee, nothing for the user to approve, the agent sends it, then it arrives with a receipt", async () => {
    const before = await balance("telecel-cash-main");
    const p = await cash({ kind: "cash_in", account_id: "telecel-cash-main", agent_code: "330918", amount_minor: 20_000 });
    expect(p.body).toMatchObject({ status: "awaiting_confirmation", fee_minor: 0, cash: { kind: "cash_in", customer_reference: expect.stringMatching(/^CI-/), deposit_received: false } });
    const id = p.body.id;
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: 20_000, fee_minor: 0 });
    // The user never approves a deposit on their own prompt.
    expect((await call("POST", `/transactions/${id}/authorise`)).body.error).toBe("agent_sends_deposit");
    expect((await call("POST", `/transactions/${id}/submit`)).body.error).toBe("agent_sends_deposit");
    const sent = await call("POST", `/dev/cash/${id}/agent-sends`);
    expect(sent.body.status).toBe("successful");
    const done = (await call("GET", `/transactions/${id}`)).body;
    expect(done).toMatchObject({ status: "successful", cash: { deposit_received: true }, receipt: { number: expect.any(String) } });
    expect(await balance("telecel-cash-main")).toBe(before + 20_000);
    expect((await call("GET", `/transactions/${id}/receipt`)).body).toMatchObject({ kind: "cash_in", total_minor: 20_000, cash: { agent_name: "Oxford Street Telecom" } });
    // Sending again changes nothing.
    expect((await call("POST", `/dev/cash/${id}/agent-sends`)).status).toBe(409);
    expect(await balance("telecel-cash-main")).toBe(before + 20_000);
  });

  it("a pending deposit arrives only when the network settles it", async () => {
    const before = await balance("mtn-momo-main");
    const p = await cash({ kind: "cash_in", amount_minor: 5000 });
    await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: 5000, fee_minor: 0 });
    await call("POST", `/dev/transactions/${p.body.id}/next-outcome`, { outcome: "pending" });
    expect((await call("POST", `/dev/cash/${p.body.id}/agent-sends`)).body.status).toBe("pending");
    expect(await balance("mtn-momo-main")).toBe(before);
    await call("POST", `/dev/transactions/${p.body.id}/settle/successful`);
    expect((await call("GET", `/transactions/${p.body.id}/status`)).body.status).toBe("successful");
    expect(await balance("mtn-momo-main")).toBe(before + 5000);
  });

  it("another user can't see or complete it", async () => {
    const p = await cash({ kind: "cash_in", amount_minor: 5000 });
    expect((await call("GET", `/transactions/${p.body.id}`, undefined, {}, "other")).status).toBe(404);
    expect((await call("POST", `/dev/cash/${p.body.id}/agent-sends`, undefined, {}, "other")).status).toBe(404);
  });
});

describe("reporting a problem (CASH-05)", () => {
  it("records a case with the references, and refuses anything that looks like a PIN", async () => {
    const p = await cash({ kind: "cash_out", amount_minor: 5000 });
    const r = await call("POST", `/transactions/${p.body.id}/report`, { reason: "cash_not_given", note: "Agent said network is down" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ case_id: expect.stringMatching(/^CASE-[0-9A-F]{8}$/), reason: "cash_not_given", status_at_report: "awaiting_confirmation", cash: { customer_reference: p.body.cash.customer_reference } });
    expect((await call("POST", `/transactions/${p.body.id}/report`, { reason: "other", note: "my pin is 1234" })).body.error).toBe("looks_like_secret");
    expect((await call("POST", `/transactions/${p.body.id}/report`, { reason: "cash_not_given" }, {}, "other")).status).toBe(404);
    expect((await call("POST", `/transactions/${p.body.id}/report`, { reason: "nope" })).status).toBe(400);
  });
});
