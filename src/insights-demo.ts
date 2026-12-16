/**
 * DEMO statement history for Insights (INS-001): four months of a person's
 * money in and out across their demo accounts, ending now. Used by the dev
 * server's demo user and by the in-browser demo. Every line is marked demo.
 *
 * It includes things Insights should notice: rent, support for mother, church
 * and bills every month; a transfer to savings; one unusually large shopping
 * payment this month; a pending and a failed payment.
 */

import { cedis, pesewas, type Pesewas } from "./money.js";
import type { InsightCategory, Movement, MovementKind } from "./insights.js";

export const DEMO_INSIGHT_ACCOUNTS = {
  momo: { id: "mtn-momo-main", name: "MTN MoMo" },
  telecel: { id: "telecel-cash-main", name: "Telecel Cash" },
  bank: { id: "gcb-savings", name: "GCB Savings" },
} as const;

type Line = {
  /** Months back from this one (0 = this month), and the day of that month. */
  month: number;
  day: number;
  direction: "in" | "out";
  amount: number;
  kind: MovementKind;
  who: string | null;
  account?: keyof typeof DEMO_INSIGHT_ACCOUNTS;
  billCategory?: string;
  suggested?: InsightCategory;
  status?: Movement["status"];
};

/** A fee like a mobile money transfer: 1%, at most GH₵10 (DEMO rate). */
const sendFee = (amount: number): Pesewas => pesewas(Math.min(1_000, Math.round(amount * 100 * 0.01)));

function plan(): Line[] {
  const lines: Line[] = [];
  for (const month of [3, 2, 1, 0]) {
    lines.push(
      { month, day: 2, direction: "out", amount: 800, kind: "send", who: "Mr. Owusu (landlord)", suggested: "housing" },
      { month, day: 5, direction: "out", amount: 300, kind: "send", who: "Maame Esi Mensah (mother)" },
      { month, day: 8, direction: "out", amount: month === 0 ? 150 : 120 + month * 5, kind: "bill", who: "ECG Prepaid", billCategory: "electricity" },
      { month, day: 12, direction: "out", amount: 199, kind: "bill", who: "DStv", billCategory: "tv", account: "bank" },
      { month, day: 3, direction: "out", amount: 20, kind: "airtime_data", who: "MTN airtime", billCategory: "airtime" },
      { month, day: 17, direction: "out", amount: 20, kind: "airtime_data", who: "MTN airtime", billCategory: "airtime" },
      { month, day: 10, direction: "out", amount: 400, kind: "cash_out", who: "Ama's Shop agent (Madina)" },
      { month, day: 26, direction: "in", amount: 2_500, kind: "received", who: "Akua's Provisions" },
      { month, day: 27, direction: "out", amount: 500, kind: "own_transfer", who: "GCB Savings" },
    );
    for (const day of [6, 13, 20, 27]) lines.push({ month, day, direction: "out", amount: 50, kind: "send", who: "Church of Pentecost, Madina", suggested: "giving", account: "telecel" });
    // Shopping and transport vary; this month transport is well up.
    lines.push(
      { month, day: 9, direction: "out", amount: 85 + month * 10, kind: "send", who: "Melcom", suggested: "shopping" },
      { month, day: 21, direction: "out", amount: 110 - month * 5, kind: "send", who: "Shoprite Accra Mall", suggested: "shopping" },
      { month, day: 7, direction: "out", amount: 35, kind: "send", who: "Bolt rides", suggested: "transport" },
      { month, day: 15, direction: "out", amount: 42, kind: "send", who: "Bolt rides", suggested: "transport" },
    );
  }
  lines.push(
    // Earlier months: occasional money from a friend, and school fees once.
    { month: 3, day: 14, direction: "in", amount: 450, kind: "received", who: "Kofi Asante" },
    { month: 2, day: 4, direction: "out", amount: 1_200, kind: "send", who: "St. Mary's School", suggested: "education", account: "bank" },
    { month: 1, day: 19, direction: "in", amount: 300, kind: "received", who: "Kofi Asante" },
    // This month: an unusually large shopping payment, more transport, one pending and one failed.
    { month: 0, day: 11, direction: "out", amount: 950, kind: "send", who: "Melcom", suggested: "shopping" },
    { month: 0, day: 4, direction: "out", amount: 60, kind: "send", who: "Bolt rides", suggested: "transport" },
    { month: 0, day: 9, direction: "out", amount: 75, kind: "send", who: "Bolt rides", suggested: "transport" },
    { month: 0, day: 14, direction: "out", amount: 68, kind: "send", who: "Bolt rides", suggested: "transport" },
    { month: 0, day: 15, direction: "out", amount: 100, kind: "send", who: "Ama Mensah", status: "pending" },
    { month: 0, day: 14, direction: "out", amount: 20, kind: "airtime_data", who: "Telecel airtime", billCategory: "airtime", account: "telecel", status: "failed" },
  );
  return lines;
}

/** DEMO movements up to `now` (nothing in the future), oldest first. */
export function demoMovements(now: Date, idPrefix = "DEMO-INS"): Movement[] {
  const out: Movement[] = [];
  let n = 0;
  for (const l of plan()) {
    const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - l.month, l.day, 9 + (n % 9), (n * 7) % 60));
    n++;
    if (at.getTime() > now.getTime() || at.getUTCMonth() !== new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - l.month, 1)).getUTCMonth()) continue;
    const account = DEMO_INSIGHT_ACCOUNTS[l.account ?? "momo"];
    const amount = cedis(l.amount);
    const fee = l.direction === "out" && (l.kind === "send" || l.kind === "own_transfer" || l.kind === "cash_out") ? sendFee(l.amount) : pesewas(0);
    out.push({
      id: `${idPrefix}-${String(n).padStart(3, "0")}`,
      at: at.toISOString(),
      direction: l.direction,
      amount,
      fee: (l.status ?? "done") === "done" ? fee : pesewas(0),
      accountId: account.id,
      accountName: account.name,
      counterparty: l.who,
      kind: l.kind,
      billCategory: l.billCategory ?? null,
      status: l.status ?? "done",
      suggested: l.suggested ?? null,
      demo: true,
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
