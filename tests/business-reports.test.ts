import { describe, expect, it } from "vitest";
import { recordEntry, voidEntry, type BusinessEntry, type EntryInput } from "../src/business.js";
import { parseBusinessCommand } from "../src/business-commands.js";
import { businessReport, csvCell, entriesCsv, previousRange, reportRange } from "../src/business-reports.js";
import { demoBusiness } from "../src/business-demo.js";
import { cedis, pesewas } from "../src/money.js";

const NOW = new Date("2026-12-16T15:00:00Z");

describe("report periods", () => {
  it("last month, and what each period is compared with", () => {
    expect(reportRange("last_month", NOW)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(reportRange("last_month", new Date("2027-01-05T10:00:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    // This month so far (16 days) against the first 16 days of last month.
    expect(previousRange({ from: "2026-12-01", to: "2026-12-16" })).toEqual({ from: "2026-11-01", to: "2026-11-16" });
    // A whole month against the whole month before, however long.
    expect(previousRange({ from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    // A week so far against the same days just before; a day against yesterday.
    expect(previousRange({ from: "2026-12-14", to: "2026-12-16" })).toEqual({ from: "2026-12-11", to: "2026-12-13" });
    expect(previousRange({ from: "2026-12-16", to: "2026-12-16" })).toEqual({ from: "2026-12-15", to: "2026-12-15" });
  });
});

describe("report", () => {
  it("this month with the demo shop: totals, comparison and invoices", () => {
    const demo = demoBusiness(NOW);
    const r = businessReport(demo.entries, demo.invoices, reportRange("month", NOW), NOW);
    expect(r.summary.net).toBe(r.summary.sales - r.summary.expenses);
    // No November records in the demo: the comparison says so rather than inventing a change.
    expect(r.previous.gaps).toEqual([{ kind: "no_records" }]);
    expect(r.invoices).toEqual({ issued: 3, issuedTotal: pesewas(115_650 + 25_000 + 72_000), collected: pesewas(115_650 + 30_000), owedNow: cedis(670), overdueNow: cedis(250) });
  });
});

describe("CSV export", () => {
  const make = (over: Partial<EntryInput>): BusinessEntry => {
    const r = recordEntry([], { id: "e", kind: "sale", amount: cedis(10), category: "goods", method: "cash", note: null, occurredOn: "2026-12-16", now: NOW, ...over });
    if (!r.ok) throw new Error(r.message);
    return r.value;
  };

  it("escapes quotes and commas, and never lets a cell run as a formula", () => {
    expect(csvCell('Rice, "big" bag')).toBe('"Rice, ""big"" bag"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+233244123456")).toBe("'+233244123456");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell(null)).toBe("");
  });

  it("lists the period's records oldest first, cancelled ones marked", () => {
    const wrong = voidEntry(make({ id: "w", amount: cedis(4_000), occurredOn: "2026-12-15" }), "Typed 4000", NOW);
    if (!wrong.ok) throw new Error();
    const entries = [
      make({ id: "a", amount: pesewas(1_250), note: "=cmd" }),
      make({ id: "b", kind: "expense", category: "transport", amount: cedis(20), occurredOn: "2026-12-14", note: "Trotro, Makola" }),
      wrong.value,
      make({ id: "old", occurredOn: "2026-11-30" }),
    ];
    expect(entriesCsv(entries, [], [], { from: "2026-12-01", to: "2026-12-16" })).toBe(
      [
        "Date,Type,Category,Paid by,Amount (GHS),Note,Invoice,Receipt,Customer,Status,Cancel reason",
        '2026-12-14,Expense,Transport,Cash,20.00,"Trotro, Makola",,,,Recorded,',
        "2026-12-15,Sale,Goods,Cash,4000.00,,,,,Cancelled,Typed 4000",
        "2026-12-16,Sale,Goods,Cash,12.50,'=cmd,,,,Recorded,",
        "",
      ].join("\r\n"),
    );
  });

  it("shows the invoice, receipt and customer for invoice payments", () => {
    const demo = demoBusiness(NOW);
    const csv = entriesCsv(demo.entries, demo.invoices, demo.customers, { from: "2026-12-14", to: "2026-12-14" });
    expect(csv).toContain("2026-12-14,Sale,Goods,Mobile money,300.00,INV-0003,INV-0003,RCT-0002,St. Mary's School canteen,Recorded,");
  });
});

describe("business commands", () => {
  const cases: Array<[string, unknown]> = [
    ["How much did I sell this week?", { kind: "sales", period: "week" }],
    ["how much did I make today", { kind: "sales", period: "today" }],
    ["What were my sales last month?", { kind: "sales", period: "last_month" }],
    ["How much did I spend on transport this month?", { kind: "expenses", period: "month", category: "transport" }],
    ["What are my expenses?", { kind: "expenses", period: "today", category: null }],
    ["What's my profit this week?", { kind: "net", period: "week" }],
    ["Who owes me?", { kind: "owed" }],
    ["How much am I owed", { kind: "owed" }],
    ["Which invoices are overdue?", { kind: "overdue" }],
    ["Show my report for last month", { kind: "report", period: "last_month" }],
    ["Record an expense of 20 cedis for transport", { kind: "record", entryKind: "expense", amount: cedis(20), category: "transport", method: null }],
    ["I sold 3 bags of rice for 150 cedis by momo", { kind: "record", entryKind: "sale", amount: cedis(150), category: null, method: "momo" }],
    ["Record a sale of GH₵ 85.50 cash", { kind: "record", entryKind: "sale", amount: pesewas(8_550), category: null, method: "cash" }],
    ["Spent 45 on ECG prepaid", { kind: "record", entryKind: "expense", amount: cedis(45), category: "utilities", method: null }],
    ["Record a sale", { kind: "record", entryKind: "sale", amount: null, category: null, method: null }],
    ["Ɛnnɛ metɔn sɛn?", { kind: "sales", period: "today" }],
    ["Hena na ɔde me ka?", { kind: "owed" }],
    ["Play some music", { kind: "unknown" }],
    ["", { kind: "unknown" }],
  ];
  it.each(cases)("%s", (said, expected) => expect(parseBusinessCommand(said)).toEqual(expected));
});
