/** INS-001 part 1: categories, totals, comparisons, recurring and unusual payments, gaps. */
import { describe, expect, it } from "vitest";
import { categoryOf, checkCorrection, findRecurring, insightSummary, ruleCategory, summaryFor, type Movement } from "../src/insights.js";
import { demoMovements } from "../src/insights-demo.js";
import { cedis, pesewas } from "../src/money.js";

const now = new Date("2026-12-16T15:00:00Z");
let n = 0;
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: `m${++n}`,
  at: "2026-12-10T10:00:00.000Z",
  direction: "out",
  amount: cedis(100),
  fee: pesewas(0),
  accountId: "momo",
  accountName: "MTN MoMo",
  counterparty: "Ama",
  kind: "send",
  billCategory: null,
  status: "done",
  suggested: null,
  demo: false,
  ...over,
});
const none = new Map();

describe("categories", () => {
  it("come from simple rules", () => {
    expect(ruleCategory(mv())).toBe("people");
    expect(ruleCategory(mv({ kind: "bill", billCategory: "electricity" }))).toBe("utilities");
    expect(ruleCategory(mv({ kind: "bill", billCategory: "data" }))).toBe("airtime_data");
    expect(ruleCategory(mv({ kind: "cash_out" }))).toBe("cash");
    expect(ruleCategory(mv({ kind: "received", direction: "in" }))).toBe("income");
    expect(ruleCategory(mv({ suggested: "food" }))).toBe("food");
    // Moving between your own accounts is never spending, whatever a statement suggests.
    expect(ruleCategory(mv({ kind: "own_transfer", suggested: "food" }))).toBe("savings");
  });
  it("a correction always wins, and must suit the direction", () => {
    const m = mv();
    expect(categoryOf(m, new Map([[m.id, "food"]]))).toBe("food");
    expect(checkCorrection(m, "food")).toEqual({ ok: true, category: "food" });
    expect(checkCorrection(m, "income")).toMatchObject({ ok: false, error: "invalid_category" });
    expect(checkCorrection(mv({ direction: "in" }), "food")).toMatchObject({ ok: false });
    expect(checkCorrection(m, null)).toEqual({ ok: true, category: null });
    expect(checkCorrection(undefined, "food")).toMatchObject({ ok: false, error: "not_found" });
  });
});

describe("totals", () => {
  it("count successful money in and out; own transfers and fees apart; pending and failed left out and said", () => {
    const list = [
      mv({ amount: cedis(100), fee: cedis(1) }),
      mv({ direction: "in", kind: "received", amount: cedis(500) }),
      mv({ kind: "own_transfer", amount: cedis(300), fee: cedis(2) }),
      mv({ status: "pending", amount: cedis(40) }),
      mv({ status: "failed", amount: cedis(20) }),
    ];
    const s = summaryFor(list, none, { from: "2026-12-01", to: "2026-12-16" });
    expect(s.totals).toEqual({ moneyIn: cedis(500), moneyOut: cedis(100), fees: cedis(3), moved: cedis(300), countIn: 1, countOut: 1 });
    expect(s.spending.map((c) => c.category)).toEqual(["people"]);
    expect(s.gaps).toEqual(expect.arrayContaining([{ kind: "pending", count: 1, amount: cedis(40) }, { kind: "failed", count: 1 }, { kind: "starts_after", day: "2026-12-10" }, { kind: "no_previous" }]));
    expect(s.previous).toBeNull();
  });
  it("a correction moves money between categories", () => {
    const m = mv();
    const s = summaryFor([m], new Map([[m.id, "food"]]), { from: "2026-12-01", to: "2026-12-16" });
    expect(s.spending[0]).toMatchObject({ category: "food", amount: cedis(100) });
  });
});

describe("recurring and unusual", () => {
  const monthly = (day: string, amount: number, who = "Landlord") => mv({ at: `${day}T09:00:00.000Z`, amount: cedis(amount), counterparty: who });
  it("same payee, about the same amount, in three different months", () => {
    const list = [monthly("2026-09-02", 800), monthly("2026-10-03", 800), monthly("2026-11-01", 820), monthly("2026-12-02", 800)];
    expect(findRecurring(list, none, "2026-12-16")).toEqual([{ name: "Landlord", category: "people", typical: cedis(800), months: 4, typicalDay: 2, lastOn: "2026-12-02" }]);
    expect(findRecurring(list.slice(0, 2), none, "2026-12-16")).toEqual([]);
    // Amounts all over the place aren't "the same payment".
    expect(findRecurring([monthly("2026-10-02", 50), monthly("2026-11-02", 400), monthly("2026-12-02", 900)], none, "2026-12-16")).toEqual([]);
  });
  it("a payment far bigger than usual for its category is flagged, but not with fewer than three to compare", () => {
    const shop = (day: string, amount: number) => mv({ at: `${day}T09:00:00.000Z`, amount: cedis(amount), suggested: "shopping", counterparty: "Melcom" });
    const list = [shop("2026-10-05", 100), shop("2026-11-05", 90), shop("2026-11-20", 110), shop("2026-12-11", 950)];
    const s = summaryFor(list, none, { from: "2026-12-01", to: "2026-12-16" });
    expect(s.unusual).toEqual([{ kind: "large_payment", movementId: list[3]!.id, name: "Melcom", category: "shopping", amount: cedis(950), typical: cedis(100), on: "2026-12-11" }]);
    expect(summaryFor(list.slice(1), none, { from: "2026-12-01", to: "2026-12-16" }).unusual).toEqual([]);
  });
});

describe("the demo history", () => {
  it("is labelled demo and shows rent, a large payment, transport up, a pending and a failed payment", () => {
    const list = demoMovements(now);
    expect(list.every((m) => m.demo && m.at <= now.toISOString())).toBe(true);
    const s = insightSummary(list, none, "month", now);
    expect(s.range).toEqual({ from: "2026-12-01", to: "2026-12-16" });
    expect(s.totals.moneyOut).toBe(cedis(3_284));
    expect(s.unusual.map((u) => (u.kind === "large_payment" ? `large ${u.name}` : `up ${u.category}`))).toEqual(["large Melcom", "up transport"]);
    expect(s.recurring.map((r) => r.name)).toContain("Maame Esi Mensah (mother)");
    expect(s.gaps.map((g) => g.kind)).toEqual(["pending", "failed", "demo"]);
    const last = insightSummary(list, none, "last_month", now);
    expect(last.totals).toMatchObject({ moneyIn: cedis(2_800), moved: cedis(500) });
  });
});
