import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { AutomationStore } from "./store";

async function seeded() {
  const store = new AutomationStore({ now: () => new Date("2026-12-15T10:00:00Z") });
  await store.seedDemoRule();
  return store;
}
const balance = (store: AutomationStore, id: string) => store.getState().accounts.find((a) => a.id === id)?.balance;

describe("AutomationStore (prototype)", () => {
  it("seeds the spec's rule as active with a mandate", async () => {
    const rule = (await seeded()).getState().automation.rules[0];
    expect(rule).toMatchObject({ name: "Wallet Balance Protection", status: "active", maxBalance: cedis(1_000) });
    expect(rule?.mandateId).toMatch(/^DEMO-MTN-MOMO-MANDATE-/);
  });

  it("GH₵4,000 arriving in MTN (GH₵1,250) sweeps the excess to GCB, fee from the transfer", async () => {
    const store = await seeded();
    store.receive("mtn-momo-main", cedis(4_000));
    // 1,250 + 4,000 = 5,250 → excess 4,250 → send 4,240, fee 10 → MTN back to exactly 1,000.
    expect(balance(store, "mtn-momo-main")).toBe(cedis(1_000));
    expect(balance(store, "gcb-savings")).toBe(cedis(3_000 + 4_240));
    expect(store.getState().log[0]).toMatchObject({ kind: "planned", amount: cedis(4_240), fee: cedis(10) });
  });

  it("the same notification twice sweeps once", async () => {
    const store = await seeded();
    store.receive("mtn-momo-main", cedis(4_000));
    const gcb = balance(store, "gcb-savings");
    store.resendLastEvent();
    expect(balance(store, "gcb-savings")).toBe(gcb);
    expect(store.getState().log[0]).toMatchObject({ kind: "duplicate" });
  });

  it("a paused rule moves nothing", async () => {
    const store = await seeded();
    const id = store.getState().automation.rules[0]!.id;
    store.pause(id);
    store.receive("mtn-momo-main", cedis(4_000));
    expect(balance(store, "mtn-momo-main")).toBe(cedis(5_250));
  });

  it("a provider without mandate support cannot activate a rule", async () => {
    const store = await seeded();
    const id = store.saveDraft({ name: "Telecel cap", sourceAccountId: "telecel-cash-main", destinationAccountId: "gcb-savings", maxBalance: cedis(200) });
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toContain("Telecel Cash doesn't support automatic transfers");
    expect(store.getState().automation.rules.find((r) => r.id === id)?.status).toBe("draft");
  });

  it("a circular rule is refused with a clear message", async () => {
    const store = await seeded();
    const id = store.saveDraft({ name: "Back to MoMo", sourceAccountId: "gcb-savings", destinationAccountId: "mtn-momo-main", maxBalance: cedis(5_000) });
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toContain("in a circle: MTN MoMo → GCB Savings → MTN MoMo");
  });

  it("editing an active rule switches it off until approved again", async () => {
    const store = await seeded();
    const rule = store.getState().automation.rules[0]!;
    store.saveDraft({ name: rule.name, sourceAccountId: rule.sourceAccountId, destinationAccountId: rule.destinationAccountId, maxBalance: cedis(1_500) }, rule.id);
    expect(store.getState().automation.rules[0]).toMatchObject({ status: "draft", maxBalance: cedis(1_500), mandateId: null });
  });
});
