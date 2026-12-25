/** The chat's readers for category budgets and susu. */
import { describe, expect, it } from "vitest";
import { budgetIn, categoryIn } from "./budgets";
import { findSusu, susuIn, type Susu } from "./susu";

describe("budgets in words", () => {
  it("set, list, remove", () => {
    expect(budgetIn("set a 300 budget for food")).toEqual({ set: { category: "food", maxMinor: 30000 } });
    expect(budgetIn("budget 200 for transport")).toEqual({ set: { category: "transport", maxMinor: 20000 } });
    expect(budgetIn("My food budget is 300 cedis")).toEqual({ set: { category: "food", maxMinor: 30000 } });
    expect(budgetIn("limit food to 300 a month")).toEqual({ set: { category: "food", maxMinor: 30000 } });
    expect(budgetIn("I want a budget of 150 for airtime")).toEqual({ set: { category: "airtime_data", maxMinor: 15000 } });
    expect(budgetIn("my budgets")).toEqual({ list: true });
    expect(budgetIn("How is my budget?")).toEqual({ list: true });
    expect(budgetIn("remove my food budget")).toEqual({ remove: "food" });
  });
  it("leaves other words alone", () => {
    expect(budgetIn("limit food to 300")).toBeNull(); // no "a month": not a monthly budget
    expect(budgetIn("don't let me spend more than 500 a day")).toBeNull();
    expect(budgetIn("send Ama 50")).toBeNull();
    expect(budgetIn("set a budget of 300")).toBeNull(); // no category
  });
  it("categories from everyday words", () => {
    expect(categoryIn("trotro")).toBe("transport");
    expect(categoryIn("chop money")).toBe("food");
    expect(categoryIn("ECG")).toBe("utilities");
    expect(categoryIn("church")).toBe("giving");
  });
});

describe("susu in words", () => {
  it("start, pay, payout, list, remove", () => {
    expect(susuIn("I pay 50 into my susu every week")).toEqual({ start: { name: "Susu", amountMinor: 5000, frequency: "weekly", collector: null } });
    expect(susuIn("I contribute 20 cedis daily to Auntie Akos susu")).toEqual({ start: { name: "Auntie Akos", amountMinor: 2000, frequency: "daily", collector: "Auntie Akos" } });
    expect(susuIn("I pay 20 into my susu every week to Akos")).toEqual({ start: { name: "Akos", amountMinor: 2000, frequency: "weekly", collector: "Akos" } });
    // A head count is never the amount.
    expect(susuIn("Start a susu with 5 people, 100 cedis every week")).toEqual({ start: { name: "Susu", amountMinor: 10000, frequency: "weekly", collector: null } });
    expect(susuIn("We are 10 members, I pay GHS 30 every month into the susu")).toMatchObject({ start: { amountMinor: 3000, frequency: "monthly" } });
    expect(susuIn("I paid my susu")).toEqual({ paid: { which: null, amountMinor: null } });
    expect(susuIn("I paid 50 into the office susu")).toEqual({ paid: { which: "Office", amountMinor: 5000 } });
    expect(susuIn("I got my susu money, 1000")).toEqual({ payout: { which: null, amountMinor: 100000 } });
    expect(susuIn("my susu")).toEqual({ list: true });
    expect(susuIn("how much have I paid into my susu?")).toEqual({ list: true });
    expect(susuIn("remove my susu")).toEqual({ remove: null });
    expect(susuIn("send Ama 50")).toBeNull();
  });
  it("finds the susu meant, never guessing between two", () => {
    const s = (id: string, name: string, collector: string | null = null) => ({ id, name, collector }) as Susu;
    expect(findSusu([s("1", "Susu")], null)?.id).toBe("1");
    expect(findSusu([s("1", "Office"), s("2", "Market", "Akos")], null)).toBeNull();
    expect(findSusu([s("1", "Office"), s("2", "Market", "Akos")], "akos")?.id).toBe("2");
  });
});
