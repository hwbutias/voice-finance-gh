import { describe, expect, it } from "vitest";
import {
  activateRule,
  addRule,
  createBalanceCapRule,
  deleteRule,
  EMPTY_STATE,
  evaluateBalanceCap,
  findCycle,
  pauseAll,
  pauseRule,
  processIncoming,
  resumeRule,
  type AutomationState,
  type BalanceCapInput,
  type BalanceCapRule,
  type IncomingEvent,
} from "../src/automation.js";
import { cedis, pesewas, type Pesewas } from "../src/money.js";
import { calculateFee } from "../src/provider/mock.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const MANDATE = { actor: "user" as const, mandateId: "DEMO-MANDATE-1", mandateExpiresAt: "2027-12-31T00:00:00Z", now: NOW };
const NO_FEE = () => pesewas(0);
/** The demo mobile money fee: 1%, min GH₵0.50, max GH₵10. */
const DEMO_FEE = (amount: Pesewas) => calculateFee(amount, { basisPoints: 100, min: pesewas(50), max: cedis(10) });

function rule(overrides: Partial<BalanceCapInput> = {}): BalanceCapRule {
  const result = createBalanceCapRule({
    id: "r1",
    name: "Wallet Balance Protection",
    sourceAccountId: "mtn",
    destinationAccountId: "gcb",
    maxBalance: cedis(1_000),
    ...overrides,
  });
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

function active(...rules: BalanceCapRule[]): AutomationState {
  let state = EMPTY_STATE;
  for (const r of rules) {
    state = addRule(state, r);
    const result = activateRule(state, r.id, MANDATE);
    if (!result.ok) throw new Error(result.message);
    state = result.value;
  }
  return state;
}

let eventCounter = 0;
function incoming(amount: Pesewas, balanceAfter: Pesewas, overrides: Partial<IncomingEvent> = {}): IncomingEvent {
  eventCounter += 1;
  return { eventId: `EV-${eventCounter}`, accountId: "mtn", amount, balanceAfter, at: "2026-12-15T11:00:00Z", ...overrides };
}

describe("PRD §17 balance-limit scenarios (fees excluded, as in the PRD)", () => {
  it.each([
    ["A", 0, 4_000, 3_000, 1_000],
    ["B", 600, 4_000, 3_600, 1_000],
    ["C", 200, 300, 0, 500],
  ])("scenario %s: GH₵%i + GH₵%i → transfer GH₵%i, keep GH₵%i", (_label, existing, received, transfer, kept) => {
    const decision = evaluateBalanceCap(rule(), cedis(existing + received), NO_FEE);
    if (transfer === 0) {
      expect(decision).toEqual({ action: "none", reason: "nothing_to_send", retained: cedis(kept) });
    } else {
      expect(decision).toEqual({ action: "transfer", amount: cedis(transfer), fee: 0, retained: cedis(kept) });
    }
  });
});

describe("fees (PRD §18.1: production must account for fees)", () => {
  it("fee from the transfer: the wallet stays exactly at the cap", () => {
    // Excess GH₵3,000. Largest a with a + fee(a) ≤ 3,000: fee is capped at GH₵10, so a = GH₵2,990.
    const decision = evaluateBalanceCap(rule(), cedis(4_000), DEMO_FEE);
    expect(decision).toEqual({ action: "transfer", amount: cedis(2_990), fee: cedis(10), retained: cedis(1_000) });
  });

  it("fee from the transfer, small excess: finds the exact largest amount", () => {
    // Excess GH₵30.00: a + max(0.50, ceil(1% a)) ≤ 30.00 → a = GH₵29.50, fee GH₵0.50.
    const decision = evaluateBalanceCap(rule(), cedis(1_030), DEMO_FEE);
    expect(decision).toEqual({ action: "transfer", amount: pesewas(2_950), fee: pesewas(50), retained: cedis(1_000) });
  });

  it("fee from the source: the whole excess moves and the fee is paid on top", () => {
    const decision = evaluateBalanceCap(rule({ feeHandling: "from_source" }), cedis(4_000), DEMO_FEE);
    expect(decision).toEqual({ action: "transfer", amount: cedis(3_000), fee: cedis(10), retained: cedis(990) });
  });

  it("skips when the fee would swallow the whole excess", () => {
    // Excess GH₵0.40, minimum fee GH₵0.50.
    expect(evaluateBalanceCap(rule(), pesewas(100_040), DEMO_FEE)).toMatchObject({ action: "none", reason: "fee_exceeds_excess" });
  });
});

describe("limits", () => {
  it("skips sweeps below the minimum transfer", () => {
    const r = rule({ minTransfer: cedis(50) });
    expect(evaluateBalanceCap(r, cedis(1_020), NO_FEE)).toMatchObject({ action: "none", reason: "below_minimum" });
  });

  it("caps a single transfer", () => {
    const r = rule({ maxPerTransfer: cedis(500) });
    expect(evaluateBalanceCap(r, cedis(4_000), NO_FEE)).toMatchObject({ action: "transfer", amount: cedis(500), retained: cedis(3_500) });
  });

  it("respects the daily limit across transfers", () => {
    const r = rule({ dailyLimit: cedis(2_000) });
    expect(evaluateBalanceCap(r, cedis(4_000), NO_FEE, cedis(1_500))).toMatchObject({ amount: cedis(500) });
    expect(evaluateBalanceCap(r, cedis(4_000), NO_FEE, cedis(2_000))).toMatchObject({ action: "none", reason: "daily_limit_reached" });
  });
});

describe("creating rules", () => {
  it("starts as a draft with no mandate", () => {
    expect(rule()).toMatchObject({ status: "draft", mandateId: null, feeHandling: "from_transfer" });
  });

  it.each<[string, Partial<BalanceCapInput>]>([
    ["same source and destination", { destinationAccountId: "mtn" }],
    ["negative cap", { maxBalance: pesewas(-1) }],
    ["zero daily limit", { dailyLimit: pesewas(0) }],
    ["zero per-transfer cap", { maxPerTransfer: pesewas(0) }],
    ["negative minimum", { minTransfer: pesewas(-5) }],
  ])("rejects %s", (_label, overrides) => {
    expect(createBalanceCapRule({ id: "x", name: "x", sourceAccountId: "mtn", destinationAccountId: "gcb", maxBalance: cedis(1), ...overrides })).toMatchObject({
      ok: false,
      error: "invalid_rule",
    });
  });
});

describe("activation (PRD §18.3: AI must not activate rules)", () => {
  it("the user can activate with a mandate", () => {
    const state = active(rule());
    expect(state.rules[0]).toMatchObject({ status: "active", mandateId: "DEMO-MANDATE-1" });
  });

  it("the assistant cannot activate a rule", () => {
    const result = activateRule(addRule(EMPTY_STATE, rule()), "r1", { ...MANDATE, actor: "ai" });
    expect(result).toMatchObject({ ok: false, error: "ai_cannot_activate" });
  });

  it("requires a mandate reference that has not expired", () => {
    const state = addRule(EMPTY_STATE, rule());
    expect(activateRule(state, "r1", { ...MANDATE, mandateId: " " })).toMatchObject({ error: "mandate_required" });
    expect(activateRule(state, "r1", { ...MANDATE, mandateExpiresAt: "2026-01-01T00:00:00Z" })).toMatchObject({ error: "mandate_expired" });
  });

  it("rejects a second cap on the same account", () => {
    const state = addRule(active(rule()), rule({ id: "r2", maxBalance: cedis(500) }));
    expect(activateRule(state, "r2", MANDATE)).toMatchObject({ ok: false, error: "conflicting_rule" });
  });

  it("rejects rules that move money in a circle (PRD §36.1)", () => {
    const state = addRule(active(rule()), rule({ id: "r2", sourceAccountId: "gcb", destinationAccountId: "mtn" }));
    const result = activateRule(state, "r2", MANDATE);
    expect(result).toMatchObject({ ok: false, error: "circular_rule" });
    expect(!result.ok && result.message).toContain("mtn → gcb → mtn");
  });

  it("allows a chain that is not a circle", () => {
    const state = addRule(active(rule()), rule({ id: "r2", sourceAccountId: "gcb", destinationAccountId: "savings" }));
    expect(activateRule(state, "r2", MANDATE).ok).toBe(true);
  });
});

describe("findCycle()", () => {
  it("finds longer circles", () => {
    const rules = [
      rule({ id: "a", sourceAccountId: "x", destinationAccountId: "y" }),
      rule({ id: "b", sourceAccountId: "y", destinationAccountId: "z" }),
      rule({ id: "c", sourceAccountId: "z", destinationAccountId: "x" }),
    ];
    expect(findCycle(rules)).toEqual(["x", "y", "z", "x"]);
    expect(findCycle(rules.slice(0, 2))).toBeNull();
  });
});

describe("processing incoming money", () => {
  it("plans a sweep when money arrives", () => {
    const { state, executions } = processIncoming(active(rule()), incoming(cedis(4_000), cedis(4_600)), NO_FEE);
    expect(executions).toEqual([
      expect.objectContaining({ ruleId: "r1", status: "planned", amount: cedis(3_600), fee: 0, reason: null }),
    ]);
    expect(state.executions).toHaveLength(1);
  });

  it("a duplicate provider event runs the rule only once (PRD §36.1)", () => {
    const event = incoming(cedis(4_000), cedis(4_000));
    const first = processIncoming(active(rule()), event, NO_FEE);
    const second = processIncoming(first.state, event, NO_FEE);
    expect(second.duplicate).toBe(true);
    expect(second.executions).toEqual([]);
    expect(second.state.executions.filter((e) => e.status === "planned")).toHaveLength(1);
  });

  it("ignores money arriving in other accounts", () => {
    const { executions } = processIncoming(active(rule()), incoming(cedis(500), cedis(5_000), { accountId: "gcb" }), NO_FEE);
    expect(executions).toEqual([]);
  });

  it("records a skip when there is nothing to send", () => {
    const { executions } = processIncoming(active(rule()), incoming(cedis(300), cedis(500)), NO_FEE);
    expect(executions).toEqual([expect.objectContaining({ status: "skipped", reason: "nothing_to_send", amount: 0 })]);
  });

  it("the daily limit counts earlier sweeps the same day", () => {
    let state = active(rule({ dailyLimit: cedis(2_000) }));
    state = processIncoming(state, incoming(cedis(1_500), cedis(2_500)), NO_FEE).state; // sweeps 1,500
    const { executions } = processIncoming(state, incoming(cedis(2_000), cedis(3_000)), NO_FEE);
    expect(executions[0]).toMatchObject({ status: "planned", amount: cedis(500) });
  });

  it("the daily limit counts earlier fees too when the fee comes from the transfer", () => {
    const TEN = () => cedis(10);
    let state = active(rule({ dailyLimit: cedis(5_000) })); // from_transfer by default
    state = processIncoming(state, incoming(cedis(4_000), cedis(5_000)), TEN).state; // 3,990 + 10 fee = 4,000 out
    const { executions } = processIncoming(state, incoming(cedis(4_000), cedis(5_000)), TEN);
    const second = executions[0]!;
    expect(second).toMatchObject({ status: "planned", amount: cedis(990), fee: cedis(10) });
    // In total, never more than the daily limit leaves the account.
    expect(cedis(4_000) + second.amount + second.fee).toBe(cedis(5_000));
  });

  it("with the fee paid on top, the daily limit counts amounts only (like a single sweep)", () => {
    const TEN = () => cedis(10);
    let state = active(rule({ dailyLimit: cedis(5_000), feeHandling: "from_source" }));
    state = processIncoming(state, incoming(cedis(4_000), cedis(5_000)), TEN).state; // sends 4,000 (+10 fee)
    const { executions } = processIncoming(state, incoming(cedis(4_000), cedis(5_000)), TEN);
    expect(executions[0]).toMatchObject({ status: "planned", amount: cedis(1_000) });
  });

  it("an expired mandate suspends the rule instead of moving money", () => {
    const state = active(rule());
    const late = incoming(cedis(4_000), cedis(4_000), { at: "2028-01-01T00:00:00Z" });
    const result = processIncoming(state, late, NO_FEE);
    expect(result.executions).toEqual([expect.objectContaining({ status: "skipped", reason: "mandate_expired" })]);
    expect(result.state.rules[0]?.status).toBe("suspended");
  });
});

describe("pause, resume, delete (PRD §36.1: pausing stops future debits)", () => {
  it("a paused rule moves no money", () => {
    const paused = pauseRule(active(rule()), "r1");
    if (!paused.ok) throw new Error(paused.message);
    expect(processIncoming(paused.value, incoming(cedis(4_000), cedis(4_000)), NO_FEE).executions).toEqual([]);
  });

  it("emergency pause stops every rule", () => {
    const state = pauseAll(active(rule(), rule({ id: "r2", sourceAccountId: "telecel", destinationAccountId: "gcb" })));
    expect(state.rules.map((r) => r.status)).toEqual(["paused", "paused"]);
  });

  it("resuming re-checks conflicts made while paused", () => {
    const paused = pauseRule(active(rule()), "r1");
    if (!paused.ok) throw new Error(paused.message);
    // While r1 was paused, another cap on the same wallet was activated.
    let state = addRule(paused.value, rule({ id: "r2", maxBalance: cedis(500) }));
    const activated = activateRule(state, "r2", MANDATE);
    if (!activated.ok) throw new Error(activated.message);
    state = activated.value;
    expect(resumeRule(state, "r1", NOW)).toMatchObject({ ok: false, error: "conflicting_rule" });
  });

  it("resume works when nothing clashes", () => {
    const paused = pauseRule(active(rule()), "r1");
    if (!paused.ok) throw new Error(paused.message);
    const resumed = resumeRule(paused.value, "r1", NOW);
    expect(resumed.ok && resumed.value.rules[0]?.status).toBe("active");
  });

  it("deleting removes the rule but keeps its history", () => {
    const swept = processIncoming(active(rule()), incoming(cedis(4_000), cedis(4_000)), NO_FEE).state;
    const deleted = deleteRule(swept, "r1");
    expect(deleted.ok && deleted.value.rules).toEqual([]);
    expect(deleted.ok && deleted.value.executions).toHaveLength(1);
  });

  it("cannot pause a draft or resume an active rule", () => {
    expect(pauseRule(addRule(EMPTY_STATE, rule()), "r1")).toMatchObject({ error: "not_allowed" });
    expect(resumeRule(active(rule()), "r1", NOW)).toMatchObject({ error: "not_allowed" });
  });
});
