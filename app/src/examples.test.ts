/** Every example question shown on the ask screens is one the screen understands, in English and Twi. */
import { describe, expect, it } from "vitest";
import { parseAgentCommand } from "../../src/agent-commands.js";
import { parseBusinessCommand } from "../../src/business-commands.js";
import { parseInsightCommand } from "../../src/insight-commands.js";
import { STRINGS as strings } from "./i18n";

describe("ask-screen examples", () => {
  for (const language of ["en", "tw"] as const) {
    const t = strings[language];
    it(`${language}: Insights, Business and Agent examples are all understood, the same way in both languages`, () => {
      expect(t.insights.ask.examples.map((e) => parseInsightCommand(e))).toEqual([
        { kind: "paid_to", period: "last_month", who: expect.any(String) },
        { kind: "spent", period: "month", category: "transport" },
        { kind: "unusual", period: "month" },
        { kind: "summary", period: "month" },
      ]);
      expect(t.business.ask.examples.map((e) => parseBusinessCommand(e))).toEqual([
        { kind: "sales", period: "week" },
        { kind: "expenses", period: "month", category: "transport" },
        { kind: "owed" },
        { kind: "record", entryKind: "expense", amount: 2000, category: "transport", method: null },
      ]);
      expect(t.agent.ask.examples.map((e) => parseAgentCommand(e))).toEqual([
        { kind: "float", network: "mtn" },
        { kind: "earnings" },
        { kind: "cash", direction: "cash_in", amount: 50_000, phone: "0244123456", network: "mtn", networkGuessed: true },
        { kind: "alert", network: "telecel", threshold: 50_000 },
      ]);
    });
  }

  it("Twi examples are in Twi (no English sentences left)", () => {
    const all = [...strings.tw.insights.ask.examples, ...strings.tw.business.ask.examples, ...strings.tw.agent.ask.examples];
    for (const e of all) expect(e).not.toMatch(/\b(how|what|did|record|deposit|alert|anything|into|when)\b/i);
  });
});
