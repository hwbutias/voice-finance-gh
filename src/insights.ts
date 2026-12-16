/**
 * Conversational financial insights (INS-001), part 1: the numbers.
 *
 * Worked out from recorded money movements only: payments made in the app,
 * and lines on account statements (money received, and DEMO history). Nothing
 * is guessed or estimated, and nothing here is an AI model: fixed rules, so the
 * same records always give the same answer.
 *
 *  - Each movement gets a category from simple rules (a bill's type, airtime,
 *    cash with an agent, a transfer between the user's own accounts…). The user
 *    can correct any category; a correction always wins.
 *  - Money out counts successful payments. Moving money between your own
 *    accounts is shown apart: it isn't spending. Fees are counted separately.
 *  - Pending payments are not counted, and failed ones are left out; the gaps
 *    list says so, along with periods the records don't fully cover.
 *  - "Unusual" means unusual for this user's own records: a payment much bigger
 *    than they usually pay in that category, or a category well up on the period
 *    before. It is a prompt to look, not a judgement or a fraud alert.
 *  - "Recurring" means the same payee, about the same amount, in at least three
 *    different months.
 *
 * Pure functions: movements in, result out. Days are Ghana time (UTC).
 */

import { dayOf, type DayRange } from "./business.js";
import { csvCell, plainCedis, previousRange, reportRange } from "./business-reports.js";
import { add, cedis, subtract, ZERO, type Pesewas } from "./money.js";

export const INSIGHT_CATEGORIES = [
  "people",
  "food",
  "transport",
  "housing",
  "education",
  "utilities",
  "airtime_data",
  "health",
  "giving",
  "shopping",
  "business",
  "cash",
  "savings",
  "income",
  "other",
] as const;
export type InsightCategory = (typeof INSIGHT_CATEGORIES)[number];

/** Categories that can describe money coming in. "savings" both ways: between your own accounts. */
export const IN_CATEGORIES: readonly InsightCategory[] = ["income", "people", "business", "cash", "savings", "other"];
export const OUT_CATEGORIES: readonly InsightCategory[] = INSIGHT_CATEGORIES.filter((c) => c !== "income");

export const INSIGHT_PERIODS = ["week", "month", "last_month"] as const;
export type InsightPeriod = (typeof INSIGHT_PERIODS)[number];

export type MovementKind = "send" | "bank_transfer" | "own_transfer" | "bill" | "airtime_data" | "cash_out" | "cash_in" | "received";

export type Movement = {
  id: string;
  /** When it happened (ISO). */
  at: string;
  direction: "in" | "out";
  amount: Pesewas;
  fee: Pesewas;
  accountId: string;
  accountName: string;
  /** Who it was paid to or came from, as the provider named them; null when unknown. */
  counterparty: string | null;
  kind: MovementKind;
  /** For bills: electricity, water, tv, internet, airtime, data. */
  billCategory: string | null;
  status: "done" | "pending" | "failed";
  /** A category the statement itself gave, if any. */
  suggested: InsightCategory | null;
  /** DEMO history, labelled as such. */
  demo: boolean;
};

export type Corrections = ReadonlyMap<string, InsightCategory>;

const UTILITY_BILLS = new Set(["electricity", "water", "tv", "internet"]);

/** The category from the rules, before any correction. */
export function ruleCategory(m: Movement): InsightCategory {
  if (m.kind === "own_transfer") return "savings";
  if (m.suggested) return m.suggested;
  switch (m.kind) {
    case "received":
      return "income";
    case "cash_in":
    case "cash_out":
      return "cash";
    case "airtime_data":
      return "airtime_data";
    case "bill":
      if (m.billCategory === "merchant") return "shopping"; // a shop paid by QR (IMG-001)
      return m.billCategory === "airtime" || m.billCategory === "data" ? "airtime_data" : UTILITY_BILLS.has(m.billCategory ?? "") ? "utilities" : "other";
    default:
      return "people";
  }
}

export const categoryOf = (m: Movement, corrections: Corrections): InsightCategory => corrections.get(m.id) ?? ruleCategory(m);

export type CorrectionResult = { ok: true; category: InsightCategory | null } | { ok: false; error: "not_found" | "invalid_category"; message: string };

/** Check a category correction. null puts the rule's category back. */
export function checkCorrection(m: Movement | undefined, category: string | null): CorrectionResult {
  if (!m) return { ok: false, error: "not_found", message: "That payment wasn't found." };
  if (category === null) return { ok: true, category: null };
  const allowed = m.direction === "in" ? IN_CATEGORIES : OUT_CATEGORIES;
  if (!(allowed as readonly string[]).includes(category)) return { ok: false, error: "invalid_category", message: "Choose one of the categories." };
  return { ok: true, category: category as InsightCategory };
}

const inRange = (m: Movement, r: DayRange) => {
  const day = dayOf(new Date(m.at));
  return day >= r.from && day <= r.to;
};

const median = (values: number[]): number => {
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};

export type CategoryTotal = { category: InsightCategory; amount: Pesewas; count: number; previous: Pesewas };
export type PersonTotal = { name: string; amount: Pesewas; count: number };
export type Recurring = { name: string; category: InsightCategory; typical: Pesewas; months: number; typicalDay: number; lastOn: string };
export type Unusual =
  | { kind: "large_payment"; movementId: string; name: string | null; category: InsightCategory; amount: Pesewas; typical: Pesewas; on: string }
  | { kind: "category_up"; category: InsightCategory; amount: Pesewas; previous: Pesewas };
export type InsightGap =
  | { kind: "no_records" }
  | { kind: "pending"; count: number; amount: Pesewas }
  | { kind: "failed"; count: number }
  | { kind: "starts_after"; day: string }
  | { kind: "no_previous" }
  | { kind: "demo" };

export type Totals = { moneyIn: Pesewas; moneyOut: Pesewas; fees: Pesewas; moved: Pesewas; countIn: number; countOut: number };

export type InsightSummary = {
  range: DayRange;
  previousRange: DayRange;
  totals: Totals;
  /** null when the records don't reach back into the period before. */
  previous: Totals | null;
  /** Money out by category, biggest first. Own transfers are not here. */
  spending: CategoryTotal[];
  /** Money in by category, biggest first. */
  income: CategoryTotal[];
  /** Who you paid most, up to five. */
  people: PersonTotal[];
  recurring: Recurring[];
  unusual: Unusual[];
  gaps: InsightGap[];
};

const LARGE_FACTOR = 3;
const LARGE_MIN_GAP = cedis(50);
const UP_FACTOR = 1.5;
const UP_MIN_PREVIOUS = cedis(50);
const UP_MIN_GAP = cedis(100);
const BASELINE_DAYS = 90;
const RECURRING_MONTHS = 3;
const RECURRING_TOLERANCE = 0.2;
const RECURRING_LOOKBACK_MONTHS = 6;

function totalsOf(done: readonly Movement[], corrections: Corrections): Totals {
  let moneyIn = ZERO;
  let moneyOut = ZERO;
  let fees = ZERO;
  let moved = ZERO;
  let countIn = 0;
  let countOut = 0;
  for (const m of done) {
    fees = add(fees, m.fee);
    if (categoryOf(m, corrections) === "savings") {
      if (m.direction === "out") moved = add(moved, m.amount);
    } else if (m.direction === "in") {
      moneyIn = add(moneyIn, m.amount);
      countIn++;
    } else {
      moneyOut = add(moneyOut, m.amount);
      countOut++;
    }
  }
  return { moneyIn, moneyOut, fees, moved, countIn, countOut };
}

function byCategory(now: readonly Movement[], before: readonly Movement[], direction: "in" | "out", corrections: Corrections): CategoryTotal[] {
  const totals = new Map<InsightCategory, CategoryTotal>();
  const row = (c: InsightCategory) => totals.get(c) ?? (totals.set(c, { category: c, amount: ZERO, count: 0, previous: ZERO }), totals.get(c)!);
  for (const m of now) {
    const c = categoryOf(m, corrections);
    if (m.direction !== direction || c === "savings") continue;
    const r = row(c);
    r.amount = add(r.amount, m.amount);
    r.count++;
  }
  for (const m of before) {
    const c = categoryOf(m, corrections);
    if (m.direction !== direction || c === "savings" || !totals.has(c)) continue;
    const r = row(c);
    r.previous = add(r.previous, m.amount);
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
}

const nameKey = (m: Movement) => (m.counterparty ?? "").trim().toLowerCase();

/** Same payee, about the same amount, in at least three different months of the last six. */
export function findRecurring(done: readonly Movement[], corrections: Corrections, upTo: string): Recurring[] {
  const [y, mo] = upTo.split("-").map(Number) as [number, number];
  const since = dayOf(new Date(Date.UTC(y, mo - RECURRING_LOOKBACK_MONTHS, 1)));
  const groups = new Map<string, Movement[]>();
  for (const m of done) {
    const day = dayOf(new Date(m.at));
    if (m.direction !== "out" || !m.counterparty || day < since || day > upTo) continue;
    const c = categoryOf(m, corrections);
    if (c === "savings") continue;
    const key = `${nameKey(m)}|${c}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const found: Recurring[] = [];
  for (const list of groups.values()) {
    const typical = median(list.map((m) => m.amount));
    const close = list.filter((m) => Math.abs(m.amount - typical) <= typical * RECURRING_TOLERANCE);
    const months = new Set(close.map((m) => m.at.slice(0, 7)));
    if (months.size < RECURRING_MONTHS) continue;
    const latest = close.reduce((a, b) => (a.at > b.at ? a : b));
    found.push({
      name: latest.counterparty!,
      category: categoryOf(latest, corrections),
      typical: typical as Pesewas,
      months: months.size,
      typicalDay: median(close.map((m) => new Date(m.at).getUTCDate())),
      lastOn: dayOf(new Date(latest.at)),
    });
  }
  return found.sort((a, b) => b.typical - a.typical || a.name.localeCompare(b.name));
}

function findUnusual(done: readonly Movement[], inPeriod: readonly Movement[], spending: CategoryTotal[], corrections: Corrections): Unusual[] {
  const found: Unusual[] = [];
  for (const m of inPeriod) {
    const c = categoryOf(m, corrections);
    if (m.direction !== "out" || c === "savings") continue;
    const from = new Date(Date.parse(m.at) - BASELINE_DAYS * 86_400_000).toISOString();
    const baseline = done.filter((b) => b.id !== m.id && b.direction === "out" && b.at < m.at && b.at >= from && categoryOf(b, corrections) === c).map((b) => b.amount);
    if (baseline.length < 3) continue;
    const typical = median(baseline);
    if (m.amount >= typical * LARGE_FACTOR && m.amount - typical >= LARGE_MIN_GAP) {
      found.push({ kind: "large_payment", movementId: m.id, name: m.counterparty, category: c, amount: m.amount, typical: typical as Pesewas, on: dayOf(new Date(m.at)) });
    }
  }
  // A category already explained by one large payment isn't flagged twice.
  const explained = new Set(found.map((u) => u.category));
  for (const s of spending) {
    if (explained.has(s.category)) continue;
    if (s.previous >= UP_MIN_PREVIOUS && s.amount >= s.previous * UP_FACTOR && s.amount - s.previous >= UP_MIN_GAP) {
      found.push({ kind: "category_up", category: s.category, amount: s.amount, previous: s.previous });
    }
  }
  return found;
}

/** Everything the Insights screen shows for one period. */
export function insightSummary(movements: readonly Movement[], corrections: Corrections, period: InsightPeriod, now: Date): InsightSummary {
  return summaryFor(movements, corrections, reportRange(period, now));
}

export function summaryFor(movements: readonly Movement[], corrections: Corrections, range: DayRange): InsightSummary {
  const before = previousRange(range);
  const done = movements.filter((m) => m.status === "done");
  const inPeriod = done.filter((m) => inRange(m, range));
  const inBefore = done.filter((m) => inRange(m, before));
  const first = movements.reduce<string | null>((min, m) => (min === null || m.at < min ? m.at : min), null);
  const firstDay = first ? dayOf(new Date(first)) : null;
  const coversBefore = firstDay !== null && firstDay <= before.from;

  const spending = byCategory(inPeriod, inBefore, "out", corrections);
  const people = new Map<string, PersonTotal>();
  for (const m of inPeriod) {
    if (m.direction !== "out" || !m.counterparty || categoryOf(m, corrections) === "savings") continue;
    const key = nameKey(m);
    const p = people.get(key) ?? { name: m.counterparty, amount: ZERO, count: 0 };
    people.set(key, { ...p, amount: add(p.amount, m.amount), count: p.count + 1 });
  }

  const gaps: InsightGap[] = [];
  const all = movements.filter((m) => inRange(m, range));
  if (inPeriod.length === 0) gaps.push({ kind: "no_records" });
  const pending = all.filter((m) => m.status === "pending");
  if (pending.length) gaps.push({ kind: "pending", count: pending.length, amount: pending.reduce<Pesewas>((s, m) => add(s, m.amount), ZERO) });
  const failed = all.filter((m) => m.status === "failed").length;
  if (failed) gaps.push({ kind: "failed", count: failed });
  if (firstDay !== null && firstDay > range.from) gaps.push({ kind: "starts_after", day: firstDay });
  if (!coversBefore && inPeriod.length > 0) gaps.push({ kind: "no_previous" });
  if (all.some((m) => m.demo)) gaps.push({ kind: "demo" });

  return {
    range,
    previousRange: before,
    totals: totalsOf(inPeriod, corrections),
    previous: coversBefore ? totalsOf(inBefore, corrections) : null,
    spending: coversBefore ? spending : spending.map((s) => ({ ...s, previous: ZERO })),
    income: byCategory(inPeriod, inBefore, "in", corrections),
    people: [...people.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)).slice(0, 5),
    recurring: findRecurring(done, corrections, range.to),
    unusual: findUnusual(done, inPeriod, coversBefore ? spending : [], corrections),
    gaps,
  };
}

/** Change from the period before, for "up GH₵40 on last month". */
export const change = (now: Pesewas, before: Pesewas): Pesewas => subtract(now, before);

export type StatementLabels = {
  headers: [string, string, string, string, string, string, string, string, string];
  direction: { in: string; out: string };
  status: Record<Movement["status"], string>;
  category: Record<InsightCategory, string>;
  demo: string;
};

/**
 * The period's payments as a CSV statement, oldest first: one row per payment,
 * money in positive and money out negative, the fee in its own column. Pending
 * and failed payments are listed with their status so nothing is hidden.
 */
export function statementCsv(movements: readonly Movement[], corrections: Corrections, range: DayRange, labels: StatementLabels): string {
  const rows = movements
    .filter((m) => inRange(m, range))
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .map((m) => {
      // Amounts are numbers this code wrote, so they go in as they are: the
      // spreadsheet guard in csvCell would turn "-300.00" into text.
      const [day, direction] = [dayOf(new Date(m.at)), labels.direction[m.direction]].map(csvCell);
      const amount = plainCedis((m.direction === "in" ? m.amount : -m.amount) as Pesewas);
      const rest = [labels.category[categoryOf(m, corrections)], m.counterparty, m.accountName, labels.status[m.status], m.demo ? labels.demo : ""].map(csvCell);
      return [day, direction, amount, plainCedis(m.fee), ...rest].join(",");
    });
  return [labels.headers.map(csvCell).join(","), ...rows].join("\r\n") + "\r\n";
}
