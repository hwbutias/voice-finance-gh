import { describe, expect, it } from "vitest";
import {
  checkProfile,
  periodRange,
  recordEntry,
  summarizeBusiness,
  voidEntry,
  type BusinessEntry,
  type EntryInput,
} from "../src/business.js";
import { cedis } from "../src/money.js";

// Wednesday 16 December 2026, 15:00 in Ghana.
const NOW = new Date("2026-12-16T15:00:00Z");

const input = (over: Partial<EntryInput> = {}): EntryInput => ({
  id: "e1",
  kind: "sale",
  amount: cedis(120),
  category: "goods",
  method: "cash",
  note: null,
  occurredOn: "2026-12-16",
  now: NOW,
  ...over,
});

const make = (over: Partial<EntryInput>): BusinessEntry => {
  const r = recordEntry([], input(over));
  if (!r.ok) throw new Error(r.message);
  return r.value;
};

describe("business profile", () => {
  it("tidies the name and trade", () => {
    expect(checkProfile({ name: "  Ama's   Provisions ", trade: "  provisions shop " })).toEqual({ ok: true, value: { name: "Ama's Provisions", trade: "provisions shop" } });
    expect(checkProfile({ name: "Ama", trade: "   " })).toEqual({ ok: true, value: { name: "Ama", trade: null } });
  });
  it("refuses a name that is too short or too long", () => {
    expect(checkProfile({ name: " A ", trade: null })).toMatchObject({ ok: false, error: "invalid_name" });
    expect(checkProfile({ name: "x".repeat(61), trade: null })).toMatchObject({ ok: false, error: "invalid_name" });
    expect(checkProfile({ name: "Ama", trade: "x".repeat(41) })).toMatchObject({ ok: false, error: "invalid_trade" });
  });
});

describe("recording sales and expenses", () => {
  it("records a sale with a tidied note", () => {
    const r = recordEntry([], input({ note: "  3 bags   of rice " }));
    expect(r).toEqual({
      ok: true,
      value: {
        id: "e1",
        kind: "sale",
        amount: cedis(120),
        category: "goods",
        method: "cash",
        note: "3 bags of rice",
        occurredOn: "2026-12-16",
        createdAt: NOW.toISOString(),
        voidedAt: null,
        voidReason: null,
        invoiceId: null,
        receiptNumber: null,
        recordedBy: null,
      },
    });
  });

  it("checks the category belongs to the kind", () => {
    expect(recordEntry([], input({ kind: "sale", category: "rent" }))).toMatchObject({ ok: false, error: "invalid_category" });
    expect(recordEntry([], input({ kind: "expense", category: "rent" })).ok).toBe(true);
    expect(recordEntry([], input({ kind: "expense", category: "goods" }))).toMatchObject({ ok: false, error: "invalid_category" });
  });

  it("refuses bad amounts, dates and notes", () => {
    expect(recordEntry([], input({ amount: cedis(0) }))).toMatchObject({ error: "invalid_amount" });
    expect(recordEntry([], input({ occurredOn: "2026-02-30" }))).toMatchObject({ error: "invalid_date" });
    expect(recordEntry([], input({ occurredOn: "16/12/2026" }))).toMatchObject({ error: "invalid_date" });
    expect(recordEntry([], input({ occurredOn: "2026-12-17" }))).toMatchObject({ error: "future_date" });
    expect(recordEntry([], input({ occurredOn: "2025-12-14" }))).toMatchObject({ error: "too_old" });
    expect(recordEntry([], input({ occurredOn: "2025-12-15" })).ok).toBe(true);
    expect(recordEntry([], input({ note: "x".repeat(121) }))).toMatchObject({ error: "invalid_note" });
  });

  it("refuses the same record twice", () => {
    expect(recordEntry([make({})], input())).toMatchObject({ ok: false, error: "duplicate_entry" });
  });
});

describe("cancelling a record", () => {
  it("keeps the record with the reason and time", () => {
    const later = new Date("2026-12-16T16:00:00Z");
    const r = voidEntry(make({}), "  typed 120, it was 12 ", later);
    expect(r).toMatchObject({ ok: true, value: { id: "e1", amount: cedis(120), voidedAt: later.toISOString(), voidReason: "typed 120, it was 12" } });
  });
  it("needs a reason, and can't cancel twice", () => {
    expect(voidEntry(make({}), " no ", NOW)).toMatchObject({ ok: false, error: "invalid_reason" });
    const once = voidEntry(make({}), "wrong amount", NOW);
    if (!once.ok) throw new Error();
    expect(voidEntry(once.value, "again", NOW)).toMatchObject({ ok: false, error: "already_voided" });
    expect(voidEntry(undefined, "wrong amount", NOW)).toMatchObject({ ok: false, error: "not_found" });
  });
});

describe("periods", () => {
  it("today, this week from Monday, this month from the 1st", () => {
    expect(periodRange("today", NOW)).toEqual({ from: "2026-12-16", to: "2026-12-16" });
    expect(periodRange("week", NOW)).toEqual({ from: "2026-12-14", to: "2026-12-16" });
    expect(periodRange("month", NOW)).toEqual({ from: "2026-12-01", to: "2026-12-16" });
    // A Monday and a Sunday.
    expect(periodRange("week", new Date("2026-12-14T08:00:00Z")).from).toBe("2026-12-14");
    expect(periodRange("week", new Date("2026-12-20T08:00:00Z")).from).toBe("2026-12-14");
  });
});

describe("cash-flow summary", () => {
  const week = periodRange("week", NOW);
  const entries = [
    make({ id: "s1", amount: cedis(300), occurredOn: "2026-12-14", method: "cash" }),
    make({ id: "s2", amount: cedis(150), occurredOn: "2026-12-16", method: "momo", category: "services" }),
    make({ id: "x1", kind: "expense", category: "stock", amount: cedis(200), occurredOn: "2026-12-14", method: "momo" }),
    make({ id: "x2", kind: "expense", category: "transport", amount: cedis(20), occurredOn: "2026-12-16" }),
    make({ id: "old", amount: cedis(999), occurredOn: "2026-12-10" }),
  ];

  it("adds up sales, expenses and money in minus money out", () => {
    const s = summarizeBusiness(entries, week, NOW);
    expect(s.sales).toBe(cedis(450));
    expect(s.expenses).toBe(cedis(220));
    expect(s.net).toBe(cedis(230));
    expect(s.salesCount).toBe(2);
    expect(s.expensesCount).toBe(2);
    expect(s.salesByCategory).toEqual([
      { category: "goods", amount: cedis(300) },
      { category: "services", amount: cedis(150) },
    ]);
    expect(s.expensesByCategory[0]).toEqual({ category: "stock", amount: cedis(200) });
    expect(s.byMethod.momo).toEqual({ in: cedis(150), out: cedis(200) });
    expect(s.byMethod.bank).toEqual({ in: cedis(0), out: cedis(0) });
  });

  it("says which days had nothing recorded", () => {
    const s = summarizeBusiness(entries, week, NOW);
    expect(s.daysCounted).toBe(3);
    expect(s.gaps).toEqual([{ kind: "days_without_records", days: 1 }]);
  });

  it("warns when no expenses were recorded, so it can't be read as profit", () => {
    const s = summarizeBusiness(entries.filter((e) => e.kind === "sale"), periodRange("today", NOW), NOW);
    expect(s.net).toBe(cedis(150));
    expect(s.gaps).toEqual([{ kind: "no_expenses" }]);
  });

  it("can go below zero, and says when there were no sales", () => {
    const s = summarizeBusiness(entries.filter((e) => e.kind === "expense"), periodRange("today", NOW), NOW);
    expect(s.net).toBe(cedis(-20));
    expect(s.gaps).toEqual([{ kind: "no_sales" }]);
  });

  it("leaves cancelled records out and counts them", () => {
    const cancelled = voidEntry(entries[0], "wrong amount", NOW);
    if (!cancelled.ok) throw new Error();
    const s = summarizeBusiness([cancelled.value, ...entries.slice(1)], week, NOW);
    expect(s.sales).toBe(cedis(150));
    expect(s.gaps).toContainEqual({ kind: "cancelled", count: 1 });
    // Monday now only has the expense, so it still counts as a day with records.
    expect(s.gaps).toContainEqual({ kind: "days_without_records", days: 1 });
  });

  it("an empty period says so", () => {
    const s = summarizeBusiness([], periodRange("month", NOW), NOW);
    expect(s.net).toBe(cedis(0));
    expect(s.daysCounted).toBe(16);
    expect(s.gaps).toEqual([{ kind: "no_records" }]);
  });
});
