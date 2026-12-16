/**
 * Business mode part 3a (BIZ-001): reports, comparison with the period before,
 * and the records as a CSV file to keep or give to an accountant.
 *
 * Same rule as the summary: totals come only from what was recorded, the net is
 * never called profit, and what may be missing is listed with the numbers.
 *
 * The CSV is safe to open in a spreadsheet: text that starts like a formula
 * (= + - @) is prefixed with ' so it is shown, not run.
 */

import { dayOf, inRange, periodRange, summarizeBusiness, type BusinessEntry, type BusinessSummary, type DayRange, type EntryCategory, type EntryKind, type PaymentMethod } from "./business.js";
import { invoiceLabel, invoiceState, outstandingByCustomer, receiptLabel, type Customer, type Invoice } from "./business-invoices.js";
import { add, ZERO, type Pesewas } from "./money.js";

export const REPORT_PERIODS = ["today", "week", "month", "last_month"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

const DAY_MS = 86_400_000;
const shift = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));

export function reportRange(period: ReportPeriod, now: Date): DayRange {
  if (period !== "last_month") return periodRange(period, now);
  const firstOfThis = `${dayOf(now).slice(0, 8)}01`;
  const lastOfPrevious = shift(firstOfThis, -1);
  return { from: `${lastOfPrevious.slice(0, 8)}01`, to: lastOfPrevious };
}

const isMonthStart = (day: string) => day.endsWith("-01");
const monthEnd = (day: string) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return dayOf(new Date(Date.UTC(y, m, 0)));
};

/**
 * The period to compare with: the month before for a month (so far: the same
 * number of days of the month before), otherwise the same number of days just before.
 */
export function previousRange(range: DayRange): DayRange {
  const days = Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / DAY_MS) + 1;
  if (isMonthStart(range.from)) {
    const prevFrom = `${shift(range.from, -1).slice(0, 8)}01`;
    const prevEnd = monthEnd(prevFrom);
    const to = shift(prevFrom, days - 1);
    return { from: prevFrom, to: to > prevEnd ? prevEnd : to };
  }
  return { from: shift(range.from, -days), to: shift(range.from, -1) };
}

export type BusinessReport = {
  range: DayRange;
  summary: BusinessSummary;
  previous: BusinessSummary;
  invoices: {
    issued: number;
    issuedTotal: Pesewas;
    /** Payments received on invoices in the period (already counted in sales). */
    collected: Pesewas;
    /** Owed now, whatever the period. */
    owedNow: Pesewas;
    overdueNow: Pesewas;
  };
};

export function businessReport(entries: readonly BusinessEntry[], invoices: readonly Invoice[], range: DayRange, now: Date): BusinessReport {
  const issued = invoices.filter((i) => i.cancelledAt === null && inRange(i.issuedOn, range));
  const collected = entries.filter((e) => e.invoiceId !== null && e.voidedAt === null && inRange(e.occurredOn, range)).reduce((s, e) => add(s, e.amount), ZERO);
  const balances = outstandingByCustomer(invoices, entries, now);
  return {
    range,
    summary: summarizeBusiness(entries, range, now),
    previous: summarizeBusiness(entries, previousRange(range), now),
    invoices: {
      issued: issued.length,
      issuedTotal: issued.reduce((s, i) => add(s, i.total), ZERO),
      collected,
      owedNow: balances.reduce((s, b) => add(s, b.outstanding), ZERO),
      overdueNow: balances.reduce((s, b) => add(s, b.overdue), ZERO),
    },
  };
}

/** One CSV cell: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Amount as plain cedis with two decimals, e.g. 1234.50 (no symbol or commas, for spreadsheets). */
export const plainCedis = (p: Pesewas) => `${p < 0 ? "-" : ""}${Math.floor(Math.abs(p) / 100)}.${String(Math.abs(p) % 100).padStart(2, "0")}`;

export type CsvLabels = {
  headers: [string, string, string, string, string, string, string, string, string, string, string];
  kind: Record<EntryKind, string>;
  category: Record<EntryCategory, string>;
  method: Record<PaymentMethod, string>;
  recorded: string;
  cancelled: string;
};

export const ENGLISH_CSV_LABELS: CsvLabels = {
  headers: ["Date", "Type", "Category", "Paid by", "Amount (GHS)", "Note", "Invoice", "Receipt", "Customer", "Status", "Cancel reason"],
  kind: { sale: "Sale", expense: "Expense" },
  category: { goods: "Goods", services: "Services", other: "Other", stock: "Stock", transport: "Transport", rent: "Rent", utilities: "Light and water", wages: "Wages", airtime_data: "Airtime and data", fees: "Fees" },
  method: { cash: "Cash", momo: "Mobile money", bank: "Bank" },
  recorded: "Recorded",
  cancelled: "Cancelled",
};

/** Every record in the period, oldest first, cancelled ones included and marked. CRLF line ends. */
export function entriesCsv(entries: readonly BusinessEntry[], invoices: readonly Invoice[], customers: readonly Customer[], range: DayRange, labels: CsvLabels = ENGLISH_CSV_LABELS): string {
  const rows = entries
    .filter((e) => inRange(e.occurredOn, range))
    .slice()
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt));
  const lines = [labels.headers.map(csvCell).join(",")];
  for (const e of rows) {
    const invoice = e.invoiceId ? invoices.find((i) => i.id === e.invoiceId) : undefined;
    const customer = invoice ? customers.find((c) => c.id === invoice.customerId) : undefined;
    // Date and amount are plain values; everything else is text, escaped.
    const text = [
      labels.kind[e.kind],
      labels.category[e.category],
      labels.method[e.method],
    ].map(csvCell);
    const rest = [
      e.note,
      invoice ? invoiceLabel(invoice.number) : null,
      e.receiptNumber !== null ? receiptLabel(e.receiptNumber) : null,
      customer?.name ?? null,
      e.voidedAt ? labels.cancelled : labels.recorded,
      e.voidReason,
    ].map(csvCell);
    lines.push([e.occurredOn, ...text, plainCedis(e.amount), ...rest].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

/** Is an invoice still owed (for lists in summaries)? */
export const owedInvoices = (invoices: readonly Invoice[], entries: readonly BusinessEntry[], now: Date) =>
  invoices.map((i) => ({ invoice: i, state: invoiceState(i, entries, now) })).filter((x) => x.state.outstanding > 0);
