import { describe, expect, it } from "vitest";
import { summarize } from "../../../src/agent.js";
import { cedis } from "../../../src/money.js";
import { AgentStore } from "./store";

const NOW = new Date("2026-12-15T11:00:00Z");
const make = () => new AgentStore(() => NOW);

describe("AgentStore (prototype)", () => {
  it("seeds a morning: 4 confirmed, 1 failed, 1 pending; low AT float", () => {
    const { ledger } = make().getState();
    expect(ledger.transactions.map((t) => t.status)).toEqual(["confirmed", "confirmed", "confirmed", "failed", "confirmed", "pending"]);
    expect(summarize(ledger, "all", NOW)).toMatchObject({ count: 4, pending: 1, deposits: cedis(750), withdrawals: cedis(1_500) });
    expect(ledger.floats.at).toBe(cedis(450));
  });

  it("a refused cash-out shows the reason and records nothing", async () => {
    const store = make();
    const before = store.getState().ledger.transactions.length;
    expect(await store.start("cash_out", "mtn", "0558800487", cedis(100_000))).toBe(false);
    expect(store.getState().error).toContain("Not enough physical cash");
    expect(store.getState().ledger.transactions).toHaveLength(before);
  });

  it("reconciliation: matches → incomplete while one is pending; balanced after it settles", async () => {
    const store = make();
    const cash = store.getState().ledger.cash;
    expect((await store.runReconciliation(cash)).status).toBe("incomplete");
    const pending = store.getState().ledger.transactions.find((t) => t.status === "pending")!;
    await store.settle(pending.id, "confirmed");
    expect((await store.runReconciliation(store.getState().ledger.cash)).status).toBe("balanced");
  });

  it("an MTN shortfall shows as a variance of −GH₵50", async () => {
    const store = make();
    await store.setFloatReport("mtn_short");
    const r = await store.runReconciliation(store.getState().ledger.cash);
    expect(r.status).toBe("variance");
    expect(r.networks.find((n) => n.network === "mtn")?.variance).toBe(-cedis(50));
  });
});
