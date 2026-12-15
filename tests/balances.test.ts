import { describe, expect, it } from "vitest";
import { summarizeBalances, type AccountBalance } from "../src/balances.js";
import { cedis } from "../src/money.js";

const momo: AccountBalance = {
  accountId: "mtn",
  displayName: "MTN MoMo",
  status: "available",
  balance: cedis(1_250),
  asOf: "2026-12-15T10:05:00.000Z",
};
const bank: AccountBalance = {
  accountId: "gcb",
  displayName: "GCB Savings",
  status: "available",
  balance: cedis(3_000),
  asOf: "2026-12-15T10:00:00.000Z",
};
const telecelDown: AccountBalance = {
  accountId: "telecel",
  displayName: "Telecel Cash",
  status: "unavailable",
  reason: "provider_unavailable",
};

describe("summarizeBalances()", () => {
  it("adds every available balance and is complete", () => {
    expect(summarizeBalances([momo, bank])).toEqual({
      total: cedis(4_250),
      complete: true,
      unavailable: [],
      asOf: "2026-12-15T10:00:00.000Z", // the oldest, so the total is never fresher than its parts
    });
  });

  it("never presents a partial total as complete", () => {
    const summary = summarizeBalances([momo, telecelDown, bank]);
    expect(summary.total).toBe(cedis(4_250));
    expect(summary.complete).toBe(false);
    expect(summary.unavailable).toEqual(["Telecel Cash"]);
  });

  it("handles no accounts at all", () => {
    expect(summarizeBalances([])).toEqual({ total: 0, complete: true, unavailable: [], asOf: null });
  });

  it("handles every account being unavailable", () => {
    expect(summarizeBalances([telecelDown])).toMatchObject({ total: 0, complete: false, asOf: null });
  });
});
