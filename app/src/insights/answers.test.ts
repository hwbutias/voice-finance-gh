/** INS-001 part 2: answers from the DEMO history, in English and Twi. */
import { describe, expect, it } from "vitest";
import { parseInsightCommand } from "../../../src/insight-commands.js";
import { STRINGS } from "../i18n";
import { answerInsightCommand, summaryText } from "./answers";
import { LocalInsights } from "./store";

const NOW = new Date("2026-12-16T15:00:00Z");
const ask = async (text: string, language: "en" | "tw" = "en") => {
  const store = new LocalInsights(() => NOW);
  const command = parseInsightCommand(text);
  const data = command.kind === "unknown" || command.kind === "statement" ? null : await store.periodData(command.period);
  return answerInsightCommand(command, data, STRINGS[language]);
};

describe("answers", () => {
  it("how much went to mother last month, saying it's DEMO history", async () => {
    const r = await ask("How much did I send to my mother last month?");
    expect(r.text).toBe("Last month you sent Maame Esi Mensah (mother) GH₵300.00. Includes DEMO history, not real payments.");
    expect(r.action).toEqual({ kind: "show", period: "last_month" });
    expect(r.speak).toBe(r.text);
  });
  it("in Twi", async () => {
    const r = await ask("Sika sɛn na mede maa me maame bosome a atwam?", "tw");
    expect(r.text).toContain("GH₵300.00");
    expect(r.text).toContain("Maame Esi Mensah");
  });
  it("someone not found says what it can see", async () => {
    const r = await ask("How much did I send to Yaw this month?");
    expect(r.text).toMatch(/^I found no completed payments to “Yaw” this month so far/);
    // The payment in progress is to Ama Mensah, so it isn't mentioned here.
    expect(r.text).not.toContain("in progress");
  });
  it("a payment still in progress is mentioned, not counted", async () => {
    const r = await ask("How much did I send to Ama Mensah this month?");
    expect(r.text).toContain("I found no completed payments");
    expect(r.text).toContain("Another payment of GH₵100.00 is still in progress.");
  });
  it("spending by category, money in, fees, unusual, regular, summary", async () => {
    const transport = (await ask("How much did I spend on transport this month?")).text;
    expect(transport).toMatch(/^This month so far you spent GH₵280.00 on transport, in 5 payments\./);
    expect(transport).not.toContain("in progress");
    expect((await ask("How much money came in last month?")).text).toMatch(/^Last month GH₵2,800.00 came in, in 2 payments\. That's money your linked accounts/);
    expect((await ask("How much did I pay in fees?")).text).toMatch(/^This month so far you paid GH₵29.15 in fees\./);
    expect((await ask("Anything unusual?")).text).toMatch(/^2 things look unusual this month so far.*Melcom: GH₵950.00/);
    expect((await ask("What are my regular payments?")).text).toMatch(/^Your regular payments: Mr\. Owusu \(landlord\), about GH₵800.00 a month/);
    const s = await ask("How am I doing this month?");
    expect(s.text).toMatch(/^This month so far: GH₵0.00 came in and GH₵3,284.00 went out, with GH₵29.15 in fees\. Most went on shopping: GH₵1,035.00\./);
    expect(s.text).toContain("1 payment of GH₵100.00 is still in progress");
  });
  it("a statement request downloads; anything else gets help and isn't spoken", async () => {
    expect((await ask("Download my statement for last month")).action).toEqual({ kind: "statement", period: "last_month" });
    expect(await ask("Hello")).toMatchObject({ speak: null, action: null });
  });
  it("the read-aloud summary matches", async () => {
    const data = (await new LocalInsights(() => NOW).periodData("last_month"))!;
    expect(summaryText(data.summary, "last_month", STRINGS.en)).toMatch(/^Last month: GH₵2,800.00 came in and GH₵2,341.00 went out/);
  });
});
