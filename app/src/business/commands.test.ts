import { describe, expect, it } from "vitest";
import { parseBusinessCommand } from "../../../src/business-commands.js";
import { cedis } from "../../../src/money.js";
import { STRINGS } from "../i18n";
import { answerBusinessCommand } from "./commands";
import { LocalBusiness } from "./store";

const NOW = new Date("2026-12-16T15:00:00Z");
const state = new LocalBusiness(() => NOW).getState();
const ask = (said: string) => answerBusinessCommand(parseBusinessCommand(said), state, STRINGS.en, NOW);

describe("business answers (demo shop)", () => {
  it("sales and expenses for a period", () => {
    expect(ask("How much did I sell today?").text).toBe("Today you recorded GH₵180.00 in sales from 1 record.");
    expect(ask("How much did I spend on transport this week?").text).toBe("This week you recorded GH₵15.00 spent on transport, from 1 record.");
    expect(ask("How much did I spend on rent this week?").text).toBe("No expenses on rent recorded this week.");
    expect(ask("How much did I spend on stock this week?").text).toBe("This week you recorded GH₵750.00 spent on stock, from 1 record.");
    expect(ask("What did I sell last month?").text).toBe("No sales recorded last month.");
  });

  it("never calls the net profit, and says what's missing", () => {
    const r = ask("What's my profit this month?");
    expect(r.text).toMatch(/^Money in minus money out this month: GH₵/);
    expect(r.text).toContain("It isn't profit.");
    expect(r.text).toContain("3 days have nothing recorded.");
    expect(r.speak).toBe(r.text);
  });

  it("who owes and what's overdue", () => {
    expect(ask("Who owes me?").text).toBe("Customers owe you GH₵670.00: St. Mary's School canteen GH₵420.00, Kojo Mensah GH₵250.00.");
    expect(ask("Which invoices are overdue?").text).toBe("1 invoice is overdue: INV-0002 from Kojo Mensah, GH₵250.00, due Sun 13 Dec.");
  });

  it("record only fills in the form; report opens the report", () => {
    const r = ask("Record an expense of 20 cedis for transport");
    expect(r.text).toBe("I've filled in an expense of GH₵20.00 for transport. Check it and tap Save record. Nothing is saved until you do.");
    expect(r.action).toEqual({ kind: "record", prefill: { kind: "expense", amount: cedis(20), category: "transport", method: null } });
    expect(ask("Show my report for last month").action).toEqual({ kind: "report", period: "last_month" });
    expect(ask("Sing a song")).toMatchObject({ speak: null, action: null });
  });
});
