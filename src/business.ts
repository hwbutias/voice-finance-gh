/**
 * Business records (PRD §20, BIZ-001), part 1: a business profile, sales and
 * expenses with categories, and a cash-flow summary for a period.
 *
 * Rules:
 *  - These are the owner's own records, kept apart from personal payments.
 *    Recording a sale or an expense never moves money.
 *  - Records are never edited or deleted. A wrong one is cancelled ("voided")
 *    with a reason and stays visible, so the history can be trusted.
 *  - The summary is "money in minus money out from what you recorded". It is
 *    never called profit, and it always says what may be missing (no expenses,
 *    days with nothing recorded), because the PRD forbids presenting incomplete
 *    records as definitive profit.
 *  - Dates are calendar days in Ghana (UTC, no daylight saving).
 *
 * Pure functions: records in, result out.
 */

import { add, subtract, ZERO, type Pesewas } from "./money.js";

export const ENTRY_KINDS = ["sale", "expense"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const SALE_CATEGORIES = ["goods", "services", "other"] as const;
export const EXPENSE_CATEGORIES = ["stock", "transport", "rent", "utilities", "wages", "airtime_data", "fees", "other"] as const;
export type SaleCategory = (typeof SALE_CATEGORIES)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type EntryCategory = SaleCategory | ExpenseCategory;

/** How the money was paid or received. Only recorded: nothing is checked with a provider. */
export const PAYMENT_METHODS = ["cash", "momo", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const TRADE_MAX = 40;
export const NOTE_MAX = 120;
export const REASON_MIN = 3;
export const REASON_MAX = 120;
/** Records can be back-dated up to a year, never future-dated. */
export const MAX_BACKDATE_DAYS = 366;

export type BusinessProfile = { id: string; name: string; trade: string | null; createdAt: string };

export type BusinessEntry = {
  id: string;
  kind: EntryKind;
  amount: Pesewas;
  category: EntryCategory;
  method: PaymentMethod;
  note: string | null;
  /** The day it happened (YYYY-MM-DD), which may be before the day it was recorded. */
  occurredOn: string;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  /** Set when this sale is a payment on an invoice (src/business-invoices.ts). */
  invoiceId: string | null;
  /** The receipt number issued for an invoice payment. */
  receiptNumber: number | null;
  /** The staff member who recorded it (src/business-staff.ts); null when the owner did. */
  recordedBy: string | null;
};

export type BusinessError =
  | "invalid_name"
  | "invalid_trade"
  | "invalid_amount"
  | "invalid_category"
  | "invalid_date"
  | "future_date"
  | "too_old"
  | "invalid_note"
  | "duplicate_entry"
  | "not_found"
  | "already_voided"
  | "invalid_reason";

export type BusinessResult<T> = { ok: true; value: T } | { ok: false; error: BusinessError; message: string };
const fail = <T>(error: BusinessError, message: string): BusinessResult<T> => ({ ok: false, error, message });

export const categoriesFor = (kind: EntryKind): readonly EntryCategory[] => (kind === "sale" ? SALE_CATEGORIES : EXPENSE_CATEGORIES);

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

/** Check a business name and trade ("provisions shop", "tailoring"). */
export function checkProfile(input: { name: string; trade: string | null }): BusinessResult<{ name: string; trade: string | null }> {
  const name = tidy(input.name);
  if (name.length < NAME_MIN || name.length > NAME_MAX) return fail("invalid_name", `Give the business a name of ${NAME_MIN} to ${NAME_MAX} characters.`);
  const trade = input.trade === null ? null : tidy(input.trade) || null;
  if (trade !== null && trade.length > TRADE_MAX) return fail("invalid_trade", `Keep the kind of business under ${TRADE_MAX} characters.`);
  return { ok: true, value: { name, trade } };
}

/** "YYYY-MM-DD" for a moment, in Ghana time (UTC). */
export const dayOf = (moment: Date): string => moment.toISOString().slice(0, 10);

const DAY_MS = 86_400_000;
const parseDay = (day: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) || dayOf(new Date(ms)) !== day ? null : ms;
};
const addDays = (day: string, n: number): string => dayOf(new Date(parseDay(day)! + n * DAY_MS));

export type EntryInput = {
  id: string;
  kind: EntryKind;
  amount: Pesewas;
  category: string;
  method: PaymentMethod;
  note: string | null;
  occurredOn: string;
  now: Date;
  /** The staff member recording it; left out when the owner records. */
  recordedBy?: string;
};

/** Check a new sale or expense against the records so far. Nothing is saved here. */
export function recordEntry(entries: readonly BusinessEntry[], input: EntryInput): BusinessResult<BusinessEntry> {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return fail("invalid_amount", "Enter an amount above zero.");
  if (!(categoriesFor(input.kind) as readonly string[]).includes(input.category)) return fail("invalid_category", "Choose one of the categories.");
  const when = parseDay(input.occurredOn);
  if (when === null) return fail("invalid_date", "That date isn't valid.");
  const today = dayOf(input.now);
  if (input.occurredOn > today) return fail("future_date", "The date can't be in the future.");
  if ((parseDay(today)! - when) / DAY_MS > MAX_BACKDATE_DAYS) return fail("too_old", "Records can go back one year at most.");
  const note = input.note === null ? null : tidy(input.note) || null;
  if (note !== null && note.length > NOTE_MAX) return fail("invalid_note", `Keep the note under ${NOTE_MAX} characters.`);
  if (entries.some((e) => e.id === input.id)) return fail("duplicate_entry", "This record was already saved.");
  return {
    ok: true,
    value: {
      id: input.id,
      kind: input.kind,
      amount: input.amount,
      category: input.category as EntryCategory,
      method: input.method,
      note,
      occurredOn: input.occurredOn,
      createdAt: input.now.toISOString(),
      voidedAt: null,
      voidReason: null,
      invoiceId: null,
      receiptNumber: null,
      recordedBy: input.recordedBy ?? null,
    },
  };
}

/** Cancel a wrong record. It stays in the history with the reason. */
export function voidEntry(entry: BusinessEntry | undefined, reason: string, now: Date): BusinessResult<BusinessEntry> {
  if (!entry) return fail("not_found", "That record wasn't found.");
  if (entry.voidedAt !== null) return fail("already_voided", "This record was already cancelled.");
  const why = tidy(reason);
  if (why.length < REASON_MIN || why.length > REASON_MAX) return fail("invalid_reason", "Say briefly why it's wrong, so the history makes sense later.");
  return { ok: true, value: { ...entry, voidedAt: now.toISOString(), voidReason: why } };
}

export const PERIODS = ["today", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];
export type DayRange = { from: string; to: string };

/** Today; this week from Monday; this month from the 1st. Always ends today. */
export function periodRange(period: Period, now: Date): DayRange {
  const to = dayOf(now);
  if (period === "today") return { from: to, to };
  if (period === "month") return { from: `${to.slice(0, 8)}01`, to };
  const weekday = (now.getUTCDay() + 6) % 7; // Monday = 0
  return { from: addDays(to, -weekday), to };
}

export const inRange = (day: string, range: DayRange) => day >= range.from && day <= range.to;

/** What the summary may be missing. Shown with every summary. */
export type SummaryGap =
  | { kind: "no_records" }
  | { kind: "no_sales" }
  | { kind: "no_expenses" }
  | { kind: "days_without_records"; days: number }
  | { kind: "cancelled"; count: number };

export type BusinessSummary = {
  range: DayRange;
  sales: Pesewas;
  expenses: Pesewas;
  /** Money in minus money out, from what was recorded. Not profit. */
  net: Pesewas;
  salesCount: number;
  expensesCount: number;
  salesByCategory: Array<{ category: EntryCategory; amount: Pesewas }>;
  expensesByCategory: Array<{ category: EntryCategory; amount: Pesewas }>;
  byMethod: Record<PaymentMethod, { in: Pesewas; out: Pesewas }>;
  daysCounted: number;
  gaps: SummaryGap[];
};

const byCategory = (entries: BusinessEntry[]) => {
  const totals = new Map<EntryCategory, Pesewas>();
  for (const e of entries) totals.set(e.category, add(totals.get(e.category) ?? ZERO, e.amount));
  return [...totals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
};

/** Cash-flow summary for a period. Cancelled records are left out, and counted in the gaps. */
export function summarizeBusiness(entries: readonly BusinessEntry[], range: DayRange, now: Date): BusinessSummary {
  const inPeriod = entries.filter((e) => inRange(e.occurredOn, range));
  const live = inPeriod.filter((e) => e.voidedAt === null);
  const sales = live.filter((e) => e.kind === "sale");
  const expenses = live.filter((e) => e.kind === "expense");
  const total = (list: BusinessEntry[]) => list.reduce((sum, e) => add(sum, e.amount), ZERO);
  const salesTotal = total(sales);
  const expensesTotal = total(expenses);

  const byMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, { in: ZERO, out: ZERO }])) as BusinessSummary["byMethod"];
  for (const e of live) {
    const slot = byMethod[e.method];
    if (e.kind === "sale") slot.in = add(slot.in, e.amount);
    else slot.out = add(slot.out, e.amount);
  }

  // Days so far in the period (not the future) with nothing recorded.
  const lastDay = range.to < dayOf(now) ? range.to : dayOf(now);
  const recorded = new Set(live.map((e) => e.occurredOn));
  let daysCounted = 0;
  let empty = 0;
  for (let day = range.from; day <= lastDay; day = addDays(day, 1)) {
    daysCounted++;
    if (!recorded.has(day)) empty++;
  }

  const gaps: SummaryGap[] = [];
  if (live.length === 0) gaps.push({ kind: "no_records" });
  else {
    if (sales.length === 0) gaps.push({ kind: "no_sales" });
    if (expenses.length === 0) gaps.push({ kind: "no_expenses" });
    if (empty > 0) gaps.push({ kind: "days_without_records", days: empty });
  }
  const cancelled = inPeriod.length - live.length;
  if (cancelled > 0) gaps.push({ kind: "cancelled", count: cancelled });

  return {
    range,
    sales: salesTotal,
    expenses: expensesTotal,
    net: subtract(salesTotal, expensesTotal),
    salesCount: sales.length,
    expensesCount: expenses.length,
    salesByCategory: byCategory(sales),
    expensesByCategory: byCategory(expenses),
    byMethod,
    daysCounted,
    gaps,
  };
}
