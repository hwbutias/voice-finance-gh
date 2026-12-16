/** INS-001 part 2: questions about your money, finding the payee, and the statement file. */
import { describe, expect, it } from "vitest";
import { matchPayee, parseInsightCommand } from "../src/insight-commands.js";
import { statementCsv, type Movement } from "../src/insights.js";
import { cedis, pesewas } from "../src/money.js";

describe("questions", () => {
  it.each([
    ["How much did I send to my mother last month?", { kind: "paid_to", period: "last_month", who: "mother" }],
    ["How much did I pay Mr. Owusu?", { kind: "paid_to", period: "month", who: "mr owusu" }],
    ["Sika sɛn na mede maa me maame bosome a atwam?", { kind: "paid_to", period: "last_month", who: "maame" }],
    ["How much did I spend on transport this week?", { kind: "spent", period: "week", category: "transport" }],
    ["How much did I pay for transport last month?", { kind: "spent", period: "last_month", category: "transport" }],
    ["What did I spend this month?", { kind: "spent", period: "month", category: null }],
    ["How much money came in last month?", { kind: "received", period: "last_month" }],
    ["How much did I pay in fees?", { kind: "fees", period: "month" }],
    ["Anything unusual?", { kind: "unusual", period: "month" }],
    ["What are my regular payments?", { kind: "recurring", period: "month" }],
    ["How am I doing this week?", { kind: "summary", period: "week" }],
    ["Download my statement for last month", { kind: "statement", period: "last_month" }],
    ["Send Ama 20 cedis", { kind: "unknown" }],
    ["Hello", { kind: "unknown" }],
  ])("%s", (text, expected) => {
    expect(parseInsightCommand(text)).toEqual(expected);
  });
});

const mv = (id: string, counterparty: string | null, over: Partial<Movement> = {}): Movement => ({
  id,
  at: "2026-11-05T09:00:00.000Z",
  direction: "out",
  amount: cedis(300),
  fee: pesewas(300),
  accountId: "momo",
  accountName: "MTN MoMo",
  counterparty,
  kind: "send",
  billCategory: null,
  status: "done",
  suggested: null,
  demo: false,
  ...over,
});

describe("finding the payee", () => {
  const list = [mv("1", "Maame Esi Mensah (mother)"), mv("2", "Mr. Owusu (landlord)"), mv("3", "Ama Mensah"), mv("4", "Kofi", { direction: "in" })];
  it("by a family word, in English or Twi", () => {
    expect(matchPayee(list, "mother").map((m) => m.id)).toEqual(["1"]);
    expect(matchPayee(list, "maame").map((m) => m.id)).toEqual(["1"]);
    expect(matchPayee(list, "landlord").map((m) => m.id)).toEqual(["2"]);
  });
  it("by every name word asked; money in never counts", () => {
    expect(matchPayee(list, "mr owusu").map((m) => m.id)).toEqual(["2"]);
    expect(matchPayee(list, "mensah").map((m) => m.id)).toEqual(["1", "3"]);
    expect(matchPayee(list, "ama mensah").map((m) => m.id)).toEqual(["3"]);
    expect(matchPayee(list, "kofi")).toEqual([]);
    expect(matchPayee(list, "yaw")).toEqual([]);
  });
});

describe("statement file", () => {
  const labels = {
    headers: ["Date", "In or out", "Amount (GHS)", "Fee (GHS)", "Category", "Paid to / from", "Account", "Status", "Note"] as [string, string, string, string, string, string, string, string, string],
    direction: { in: "In", out: "Out" },
    status: { done: "Completed", pending: "In progress", failed: "Failed" },
    category: { people: "Sent to people", income: "Money received", food: "Food" } as never,
    demo: "DEMO",
  };
  it("lists the period oldest first, money out negative, with status, and is safe in a spreadsheet", () => {
    const list = [
      mv("b", "=HYPERLINK(\"x\")", { at: "2026-11-20T09:00:00.000Z", status: "pending", fee: pesewas(0) }),
      mv("a", "Maame, Esi", { demo: true }),
      mv("c", null, { direction: "in", kind: "received", amount: pesewas(2550), fee: pesewas(0), at: "2026-11-21T09:00:00.000Z" }),
      mv("old", "Earlier", { at: "2026-10-31T09:00:00.000Z" }),
    ];
    const csv = statementCsv(list, new Map([["a", "food"]]), { from: "2026-11-01", to: "2026-11-30" }, labels);
    expect(csv.split("\r\n")).toEqual([
      "Date,In or out,Amount (GHS),Fee (GHS),Category,Paid to / from,Account,Status,Note",
      '2026-11-05,Out,-300.00,3.00,Food,"Maame, Esi",MTN MoMo,Completed,DEMO',
      `2026-11-20,Out,-300.00,0.00,Sent to people,"'=HYPERLINK(""x"")",MTN MoMo,In progress,`,
      "2026-11-21,In,25.50,0.00,Money received,,MTN MoMo,Completed,",
      "",
    ]);
  });
});
