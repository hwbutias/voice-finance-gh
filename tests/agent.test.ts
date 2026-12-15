import { describe, expect, it } from "vitest";
import {
  AGENT_NETWORKS,
  availableCash,
  availableFloat,
  createLedger,
  lowFloatAlerts,
  reconcile,
  setFloatAlert,
  settleAgentTransaction,
  startAgentTransaction,
  summarize,
  type AgentLedger,
  type AgentNetwork,
  type AgentTransactionKind,
} from "../src/agent.js";
import { cedis, pesewas, type Pesewas } from "../src/money.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const schedule = { basisPoints: 50, min: pesewas(10), max: cedis(5) }; // 0.5%, 10p to GH₵5
const base = () =>
  createLedger({
    floats: { mtn: cedis(2_000), telecel: cedis(800), at: cedis(300) },
    cash: cedis(1_500),
    commissionSchedule: { mtn: schedule, telecel: schedule, at: schedule },
  });

function start(ledger: AgentLedger, id: string, kind: AgentTransactionKind, network: AgentNetwork, amount: Pesewas, now = NOW) {
  const r = startAgentTransaction(ledger, { id, kind, network, amount, customerPhone: "0558800487", now });
  if (!r.ok) throw new Error(r.message);
  return r.value;
}
function settle(ledger: AgentLedger, id: string, outcome: "confirmed" | "failed" = "confirmed") {
  const r = settleAgentTransaction(ledger, id, outcome, `DEMO-REF-${id}`, NOW);
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

describe("starting a cash-in / cash-out", () => {
  it("records it as pending and moves nothing yet", () => {
    const l = start(base(), "t1", "cash_in", "mtn", cedis(500));
    expect(l.transactions[0]).toMatchObject({ status: "pending", customerPhoneE164: "+233558800487", commission: pesewas(250) });
    expect(l.floats.mtn).toBe(cedis(2_000));
    expect(l.cash).toBe(cedis(1_500));
  });

  it("reserves float for pending deposits and cash for pending withdrawals", () => {
    let l = start(base(), "t1", "cash_in", "mtn", cedis(500));
    l = start(l, "t2", "cash_out", "telecel", cedis(400));
    expect(availableFloat(l, "mtn")).toBe(cedis(1_500));
    expect(availableCash(l)).toBe(cedis(1_100));
  });

  it("refuses a deposit larger than the available float on that network", () => {
    let l = start(base(), "t1", "cash_in", "at", cedis(200));
    const r = startAgentTransaction(l, { id: "t2", kind: "cash_in", network: "at", amount: cedis(101), customerPhone: "0241112233", now: NOW });
    expect(r).toMatchObject({ ok: false, error: "insufficient_float" });
    expect(r.ok || r.message).toContain("AT Money");
    // Another network's float doesn't help.
    l = start(l, "t3", "cash_in", "mtn", cedis(101));
    expect(availableFloat(l, "at")).toBe(cedis(100));
  });

  it("refuses a withdrawal larger than the cash on hand", () => {
    const r = startAgentTransaction(base(), { id: "t1", kind: "cash_out", network: "mtn", amount: cedis(1_501), customerPhone: "0558800487", now: NOW });
    expect(r).toMatchObject({ ok: false, error: "insufficient_cash" });
  });

  it.each([
    [cedis(0), "invalid_amount"],
    [-100 as Pesewas, "invalid_amount"],
    [10.5 as Pesewas, "invalid_amount"],
  ])("refuses amount %s", (amount, error) => {
    expect(startAgentTransaction(base(), { id: "t", kind: "cash_in", network: "mtn", amount, customerPhone: "0558800487", now: NOW })).toMatchObject({ ok: false, error });
  });

  it("refuses an invalid customer number and a repeated ID", () => {
    expect(startAgentTransaction(base(), { id: "t", kind: "cash_in", network: "mtn", amount: cedis(5), customerPhone: "0558", now: NOW })).toMatchObject({ ok: false, error: "invalid_phone" });
    const l = start(base(), "t", "cash_in", "mtn", cedis(5));
    expect(startAgentTransaction(l, { id: "t", kind: "cash_in", network: "mtn", amount: cedis(5), customerPhone: "0558800487", now: NOW })).toMatchObject({ ok: false, error: "duplicate_transaction" });
  });
});

describe("provider confirmation", () => {
  it("a confirmed deposit: float down, cash up, commission recorded", () => {
    const l = settle(start(base(), "t1", "cash_in", "mtn", cedis(500)), "t1");
    expect(l.floats.mtn).toBe(cedis(1_500));
    expect(l.cash).toBe(cedis(2_000));
    expect(l.transactions[0]).toMatchObject({ status: "confirmed", providerReference: "DEMO-REF-t1", commission: cedis(2) + pesewas(50) });
  });

  it("a confirmed withdrawal: float up, cash down", () => {
    const l = settle(start(base(), "t1", "cash_out", "telecel", cedis(200)), "t1");
    expect(l.floats.telecel).toBe(cedis(1_000));
    expect(l.cash).toBe(cedis(1_300));
  });

  it("a failed transaction moves nothing, releases the reservation and earns nothing", () => {
    const l = settle(start(base(), "t1", "cash_out", "mtn", cedis(1_000)), "t1", "failed");
    expect(l.cash).toBe(cedis(1_500));
    expect(availableCash(l)).toBe(cedis(1_500));
    expect(l.transactions[0]?.commission).toBe(0);
  });

  it("the same confirmation twice applies once", () => {
    const once = settle(start(base(), "t1", "cash_in", "mtn", cedis(500)), "t1");
    const twice = settle(once, "t1");
    expect(twice).toBe(once);
    expect(twice.floats.mtn).toBe(cedis(1_500));
  });

  it("a different answer after a final one is an error", () => {
    const l = settle(start(base(), "t1", "cash_in", "mtn", cedis(500)), "t1");
    expect(settleAgentTransaction(l, "t1", "failed", "X", NOW)).toMatchObject({ ok: false, error: "conflicting_status" });
  });

  it("needs a known transaction and a provider reference", () => {
    const l = start(base(), "t1", "cash_in", "mtn", cedis(5));
    expect(settleAgentTransaction(l, "nope", "confirmed", "X", NOW)).toMatchObject({ ok: false, error: "not_found" });
    expect(settleAgentTransaction(l, "t1", "confirmed", "  ", NOW)).toMatchObject({ ok: false, error: "reference_required" });
  });
});

describe("summary", () => {
  const day = () => {
    let l = base();
    l = settle(start(l, "a", "cash_in", "mtn", cedis(500)), "a");
    l = settle(start(l, "b", "cash_out", "telecel", cedis(200)), "b");
    l = settle(start(l, "c", "cash_in", "telecel", cedis(100)), "c", "failed");
    l = start(l, "d", "cash_out", "mtn", cedis(50));
    l = settle(start(l, "old", "cash_in", "mtn", cedis(10), new Date("2026-12-14T23:59:00Z")), "old");
    return l;
  };

  it("all networks: totals today only, confirmed only", () => {
    const s = summarize(day(), "all", NOW);
    expect(s).toMatchObject({ deposits: cedis(500), withdrawals: cedis(200), count: 2, pending: 1, cash: cedis(1_810) });
    expect(s.commissions).toBe(pesewas(250 + 100));
    expect(s.float).toBe(cedis(1_490 + 1_000 + 300));
  });

  it("one network: only that network's float and activity; cash is shared", () => {
    const s = summarize(day(), "telecel", NOW);
    expect(s).toMatchObject({ float: cedis(1_000), deposits: 0, withdrawals: cedis(200), count: 1, pending: 0, cash: cedis(1_810) });
  });
});

describe("low-float alerts", () => {
  it("fires when available float is at or below the threshold, including pending deposits", () => {
    let l = setFloatAlert(base(), "telecel", cedis(500));
    expect(lowFloatAlerts(l)).toEqual([]);
    l = start(l, "t1", "cash_in", "telecel", cedis(300));
    expect(lowFloatAlerts(l)).toEqual([{ network: "telecel", threshold: cedis(500), available: cedis(500) }]);
  });

  it("one alert per network: setting again replaces it", () => {
    const l = setFloatAlert(setFloatAlert(base(), "at", cedis(100)), "at", cedis(400));
    expect(l.alerts).toEqual([{ network: "at", threshold: cedis(400) }]);
    expect(lowFloatAlerts(l)).toHaveLength(1);
  });
});

describe("reconciliation", () => {
  const exact = (l: AgentLedger) => ({ ...l.floats });

  it("balanced when providers and counted cash match the records", () => {
    const l = settle(start(base(), "t1", "cash_in", "mtn", cedis(500)), "t1");
    const r = reconcile(l, { reportedFloats: exact(l), countedCash: l.cash, now: NOW });
    expect(r.status).toBe("balanced");
    expect(r.networks.map((n) => n.variance)).toEqual([0, 0, 0]);
  });

  it("reports a float difference per network and a cash difference", () => {
    const l = base();
    const r = reconcile(l, { reportedFloats: { ...exact(l), mtn: cedis(1_950) }, countedCash: cedis(1_480), now: NOW });
    expect(r.status).toBe("variance");
    expect(r.networks.find((n) => n.network === "mtn")?.variance).toBe(-cedis(50));
    expect(r.cash.variance).toBe(-cedis(20));
  });

  it("never 'balanced' while a transaction is pending or a provider is unreachable", () => {
    const pending = start(base(), "t1", "cash_in", "mtn", cedis(5));
    expect(reconcile(pending, { reportedFloats: exact(pending), countedCash: pending.cash, now: NOW })).toMatchObject({ status: "incomplete", pendingTransactionIds: ["t1"] });
    const l = base();
    const r = reconcile(l, { reportedFloats: { ...exact(l), at: null }, countedCash: l.cash, now: NOW });
    expect(r.status).toBe("incomplete");
    expect(r.networks.find((n) => n.network === "at")).toMatchObject({ reported: null, variance: null });
  });

  it("covers every network", () => {
    const l = base();
    expect(reconcile(l, { reportedFloats: exact(l), countedCash: l.cash, now: NOW }).networks.map((n) => n.network)).toEqual([...AGENT_NETWORKS]);
  });
});
