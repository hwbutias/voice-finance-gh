import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { AutomationStore, LIMIT_REQUIRED } from "./store";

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
    await store.receive("mtn-momo-main", cedis(4_000));
    // 1,250 + 4,000 = 5,250 → excess 4,250 → send 4,240, fee 10 → MTN back to exactly 1,000.
    expect(balance(store, "mtn-momo-main")).toBe(cedis(1_000));
    expect(balance(store, "gcb-savings")).toBe(cedis(3_000 + 4_240));
    expect(store.getState().log[0]).toMatchObject({ kind: "planned", amount: cedis(4_240), fee: cedis(10) });
  });

  it("the same notification twice sweeps once", async () => {
    const store = await seeded();
    await store.receive("mtn-momo-main", cedis(4_000));
    const gcb = balance(store, "gcb-savings");
    await store.resendLastEvent();
    expect(balance(store, "gcb-savings")).toBe(gcb);
    expect(store.getState().log[0]).toMatchObject({ kind: "duplicate" });
  });

  it("a paused rule moves nothing", async () => {
    const store = await seeded();
    const id = store.getState().automation.rules[0]!.id;
    await store.pause(id);
    await store.receive("mtn-momo-main", cedis(4_000));
    expect(balance(store, "mtn-momo-main")).toBe(cedis(5_250));
  });

  it("a provider without mandate support cannot activate a rule", async () => {
    const store = await seeded();
    const id = await store.saveDraft({ name: "Telecel cap", sourceAccountId: "telecel-cash-main", destinationAccountId: "gcb-savings", maxBalance: cedis(200), dailyLimit: cedis(500) });
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toContain("Telecel Cash doesn't support automatic transfers");
    expect(store.getState().automation.rules.find((r) => r.id === id)?.status).toBe("draft");
  });

  it("a circular rule is refused with a clear message", async () => {
    const store = await seeded();
    const id = await store.saveDraft({ name: "Back to MoMo", sourceAccountId: "gcb-savings", destinationAccountId: "mtn-momo-main", maxBalance: cedis(5_000), dailyLimit: cedis(500) });
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toContain("in a circle: MTN MoMo → GCB Savings → MTN MoMo");
  });

  it("editing an active rule switches it off until approved again", async () => {
    const store = await seeded();
    const rule = store.getState().automation.rules[0]!;
    await store.saveDraft({ name: rule.name, sourceAccountId: rule.sourceAccountId, destinationAccountId: rule.destinationAccountId, maxBalance: cedis(1_500) }, rule.id);
    expect(store.getState().automation.rules[0]).toMatchObject({ status: "draft", maxBalance: cedis(1_500), mandateId: null });
  });

  it("a rule needs a limit before it can be switched on (same rule as the server)", async () => {
    const store = await seeded();
    const id = await store.saveDraft({ name: "No limit", sourceAccountId: "at-money-main", destinationAccountId: "gcb-savings", maxBalance: cedis(100) });
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toBe(LIMIT_REQUIRED);
  });

  it("previews the current balance and the PRD's examples", async () => {
    const store = await seeded();
    const preview = await store.preview({ name: "P", sourceAccountId: "mtn-momo-main", destinationAccountId: "gcb-savings", maxBalance: cedis(1_000) });
    if (!preview.ok) throw new Error(preview.message);
    expect(preview.now).toMatchObject({ balance: cedis(1_250), decision: { moves: true, amount: 24_752, fee: 248, keeps: cedis(1_000) } });
    expect(preview.scenarios[0]).toMatchObject({ start: 0, incoming: cedis(4_000), decision: { moves: true, amount: cedis(2_990), fee: cedis(10) } });
    expect(preview.scenarios[2]?.decision).toMatchObject({ moves: false, reason: "nothing_to_send" });
  });

  it("a preview of an invalid rule explains why, with account names", async () => {
    const store = await seeded();
    const preview = await store.preview({ name: "Same", sourceAccountId: "mtn-momo-main", destinationAccountId: "mtn-momo-main", maxBalance: cedis(1_000) });
    expect(preview.ok).toBe(false);
    if (!preview.ok) expect(preview.message).not.toContain("mtn-momo-main");
  });
});
