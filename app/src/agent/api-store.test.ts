/** Agent mode's store, against the real dev API server and an in-memory database. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { availableFloat, expectedCommission, summarize } from "../../../src/agent.js";
import { AgentRepository, openDatabase, type Database } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiAgentStore } from "./api-store";

const TOKEN = "test-token-0123456789abcdef0123456789";
let db: Database;
let server: Server;
let base: string;

beforeEach(async () => {
  db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function loaded() {
  const store = new ApiAgentStore({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
  expect(await store.load()).toBe(true);
  return store;
}
const savedLedger = () => new AgentRepository(db).load(new AgentRepository(db).agentIdForUser(DEMO_USER)!)!;

describe("agent mode over the API", () => {
  it("rebuilds the agent's ledger from the server", async () => {
    const { ledger } = (await loaded()).getState();
    const saved = savedLedger();
    expect(ledger.floats).toEqual(saved.floats);
    expect(ledger.cash).toBe(saved.cash);
    expect(ledger.alerts).toEqual(saved.alerts);
    expect(ledger.commissionSchedule).toEqual(saved.commissionSchedule);
    // So the screen's live estimates match what the server will record.
    expect(expectedCommission(ledger, "mtn", cedis(200))).toBe(expectedCommission(saved, "mtn", cedis(200)));
  });

  it("a cash-in is saved as pending (float held), then confirmed by the network", async () => {
    const store = await loaded();
    const mtnBefore = availableFloat(store.getState().ledger, "mtn");
    expect(await store.start("cash_in", "mtn", "0558800487", cedis(200))).toBe(true);
    const tx = store.getState().ledger.transactions.at(-1)!;
    expect(tx).toMatchObject({ status: "pending", amount: cedis(200), customerPhoneE164: "055 ••• 0487" });
    expect(availableFloat(store.getState().ledger, "mtn")).toBe(mtnBefore - cedis(200));
    expect(savedLedger().transactions.at(-1)?.status).toBe("pending");

    await store.settle(tx.id, "confirmed");
    expect(store.getState().ledger.transactions.at(-1)?.status).toBe("confirmed");
    expect(summarize(store.getState().ledger, "all", new Date())).toMatchObject({ count: 1, deposits: cedis(200), pending: 0 });
  });

  it("a refused transaction shows the server's reason and records nothing", async () => {
    const store = await loaded();
    expect(await store.start("cash_out", "mtn", "0558800487", cedis(100_000))).toBe(false);
    expect(store.getState().error).toContain("Not enough physical cash");
    expect(savedLedger().transactions).toEqual([]);
  });

  it("customer numbers never arrive in full", async () => {
    const store = await loaded();
    await store.start("cash_in", "mtn", "0558800487", cedis(50));
    expect(JSON.stringify(store.getState())).not.toContain("558800487");
  });

  it("reconciliation runs on the server, is saved, and comes back after a reload", async () => {
    const store = await loaded();
    const balanced = await store.runReconciliation(store.getState().ledger.cash);
    expect(balanced?.status).toBe("balanced");

    await store.setFloatReport("mtn_short");
    const short = await store.runReconciliation(store.getState().ledger.cash);
    expect(short?.status).toBe("variance");
    expect(short?.networks.find((n) => n.network === "mtn")?.variance).toBe(-cedis(50));

    const again = new ApiAgentStore({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
    await again.load();
    expect(again.getState().reconciliation?.status).toBe("variance");
  });

  it("if the server is down, the screen says so", async () => {
    const store = new ApiAgentStore({ baseUrl: "http://127.0.0.1:1" });
    expect(await store.load()).toBe(false);
    expect(store.getState().error).toContain("can't be reached");
  });
});
