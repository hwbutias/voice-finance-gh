/** Cash with an agent (CASH-001), against the in-browser demo and the real dev API server. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { openDatabase } from "../../../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiCash, CashFlow, LocalCash, STILL_WAITING_CASH, type CashBackend } from "./store";

const TOKEN = "test-token-0123456789abcdef0123456789";
let server: Server | null = null;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function apiBackend(): Promise<CashBackend> {
  const db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  return new ApiCash({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, headers: { Authorization: `Bearer ${TOKEN}` } });
}

const backends: [string, () => Promise<CashBackend>][] = [
  ["local", async () => new LocalCash()],
  ["api", apiBackend],
];

describe.each(backends)("cash flow (%s)", (_name, make) => {
  let flow: CashFlow;
  beforeEach(async () => {
    server = null;
    flow = new CashFlow(await make());
    await flow.load();
  });

  it("starts with the fullest wallet and the agents that serve it; bank accounts come last", () => {
    const s = flow.getState();
    expect(s.accountId).toBe("mtn-momo-main");
    expect(s.accounts.at(-1)?.network).toBeNull();
    expect(s.nearby.map((a) => a.code)).toEqual(["482913", "517204", "274650"]);
  });

  it("withdraw: check the agent, see the fee, approve on the provider prompt, then the agent may hand over the cash", async () => {
    expect(await flow.checkAgent("902117")).toBe(false);
    expect(flow.getState().error).toMatch(/not authorised/);
    expect(await flow.checkAgent("482913")).toBe(true);
    expect(flow.getState().agent).toMatchObject({ name: "Adom Mobile Money Centre", area: "Madina Market, Accra" });

    expect(await flow.prepare(cedis(100))).toBe(true);
    const quoted = flow.getState().payment!;
    expect(quoted).toMatchObject({ kind: "cash_out", status: "awaiting_confirmation", amount: 10_000, network: "MTN MoMo", releaseCash: false, customerReference: expect.stringMatching(/^CO-/) });
    expect(quoted.total).toBe(10_000 + quoted.fee);

    expect(await flow.confirm()).toBe(true);
    expect(await flow.submit()).toBe(false);
    expect(flow.getState().error).toBe(STILL_WAITING_CASH);
    expect(flow.getState().payment!.releaseCash).toBe(false);

    await flow.backend.approveDemo(flow.getState().payment!);
    expect(await flow.submit()).toBe(true);
    expect(flow.getState()).toMatchObject({ step: "done", payment: { status: "successful", releaseCash: true, providerReference: expect.any(String) } });
    expect(await flow.receipt()).toMatchObject({ kind: "cash_out", cash: { agent_code: "482913", customer_reference: quoted.customerReference } });
  });

  it("deposit: no fee and nothing to approve; it arrives once the agent sends it", async () => {
    await flow.chooseAccount("telecel-cash-main");
    flow.setKind("cash_in");
    expect(flow.getState().nearby.map((a) => a.code)).toEqual(["482913", "330918", "274650"]);
    await flow.checkAgent("330918");
    expect(await flow.prepare(cedis(200))).toBe(true);
    expect(flow.getState().payment).toMatchObject({ kind: "cash_in", fee: 0, total: 20_000, customerReference: expect.stringMatching(/^CI-/) });
    expect(await flow.confirm()).toBe(true);
    expect(flow.getState().step).toBe("approve");
    // Not sent yet.
    expect(await flow.refresh()).toBe(false);
    await flow.backend.agentSendsDemo(flow.getState().payment!);
    expect(await flow.refresh()).toBe(true);
    expect(flow.getState()).toMatchObject({ step: "done", payment: { status: "successful", depositReceived: true } });
    const accounts = await flow.backend.accounts();
    expect(accounts.find((a) => a.id === "telecel-cash-main")!.available).toBe(cedis(800));
  });

  it("refuses an agent on another network or with too little cash, and a bank account", async () => {
    await flow.checkAgent("330918");
    expect(await flow.prepare(cedis(50))).toBe(false);
    expect(flow.getState().error).toMatch(/doesn't serve MTN MoMo/);
    await flow.checkAgent("274650");
    expect(await flow.prepare(cedis(200))).toBe(false);
    expect(flow.getState().error).toMatch(/doesn't have that much cash/);
    await flow.chooseAccount("gcb-savings");
    await flow.checkAgent("482913");
    expect(await flow.prepare(cedis(50))).toBe(false);
    expect(flow.getState().error).toMatch(/wallet, not a bank account/);
  });

  it("report a problem (CASH-05): a case number, never a PIN", async () => {
    await flow.checkAgent("482913");
    await flow.prepare(cedis(20));
    expect(await flow.report("other", "my pin is 1234")).toBe(false);
    expect(await flow.report("cash_not_given", "The agent said the network was down")).toBe(true);
    expect(flow.getState().caseId).toMatch(/^CASE-/);
  });
});
