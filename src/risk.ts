/**
 * Fraud and scam warnings before a payment (PRD FRAUD-001, §21.3).
 *
 * Fixed rules, no AI. They look at the payment about to be confirmed and the
 * user's own payment history, and say what looks risky and why:
 *
 *   new_recipient        never paid this person before                       caution
 *   name_mismatch        the provider's name differs from the one expected   caution
 *   large_new_recipient  a big first payment to someone new                  high
 *   unusual_amount       far above what this user usually sends              high
 *   rapid_payments       several payments in a few minutes                   high
 *   scam_words           the request sounds like a common scam               high
 *
 * "high" means the user must say they have checked before confirming (the
 * server enforces it). This is a warning, never a verdict: the words shown
 * say "could be", and the user decides. Nothing here blocks a payment by
 * itself or claims that anyone is a fraudster (PRD: risk scores are not proof).
 *
 * The user's words are never stored: the device matches them against the
 * patterns below and sends only the pattern's code.
 */

import type { TransactionStatus } from "./lifecycle.js";
import { cedis, type Pesewas } from "./money.js";

export const SCAM_PATTERNS = ["refund_mistake", "prize", "impersonation", "investment", "unlock_fee"] as const;
export type ScamPattern = (typeof SCAM_PATTERNS)[number];

export type RiskSignal =
  | { code: "new_recipient" }
  | { code: "name_mismatch" }
  | { code: "large_new_recipient"; amount: Pesewas }
  | { code: "unusual_amount"; amount: Pesewas; typical: Pesewas }
  | { code: "rapid_payments"; count: number; minutes: number }
  | { code: "scam_words"; pattern: ScamPattern };

export type RiskLevel = "none" | "caution" | "high";
export type RiskAssessment = { level: RiskLevel; signals: RiskSignal[] };

/**
 * A past payment from this user, from the app's own records. not_sent: never
 * confirmed (or cancelled/expired); pending: confirmed and on its way.
 */
export type PastPayment = { recipientId: string; amount: Pesewas; at: string; status: "successful" | "failed" | "pending" | "not_sent" };

/** A lifecycle status as a PastPayment status. */
export function pastStatus(status: TransactionStatus): PastPayment["status"] {
  if (status === "successful") return "successful";
  if (status === "failed" || status === "reversed") return "failed";
  if (["authorised", "submitted", "processing", "pending", "unknown", "disputed"].includes(status)) return "pending";
  return "not_sent";
}

/** Hints only the device can know. They can add warnings, never remove one. */
export type RiskHints = { scam: ScamPattern | null; nameMismatch: boolean };

export const LARGE_TO_NEW: Pesewas = cedis(1_000);
/** "Unusual" needs at least this many completed payments to compare with, ... */
export const MIN_HISTORY = 3;
/** ... and this many times their median, and at least this much. */
export const UNUSUAL_MULTIPLE = 3;
export const UNUSUAL_FLOOR: Pesewas = cedis(500);
/** This many payments (this one included) within RAPID_MINUTES. */
export const RAPID_COUNT = 3;
export const RAPID_MINUTES = 10;

const HIGH: ReadonlySet<RiskSignal["code"]> = new Set(["large_new_recipient", "unusual_amount", "rapid_payments", "scam_words"]);

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function assessPayment(input: {
  recipientId: string;
  amount: Pesewas;
  now: Date;
  history: readonly PastPayment[];
  hints: RiskHints;
}): RiskAssessment {
  const { recipientId, amount, now, history, hints } = input;
  const signals: RiskSignal[] = [];
  const completed = history.filter((p) => p.status === "successful");

  if (hints.scam) signals.push({ code: "scam_words", pattern: hints.scam });

  const known = completed.some((p) => p.recipientId === recipientId);
  if (!known) {
    if (amount >= LARGE_TO_NEW) signals.push({ code: "large_new_recipient", amount });
    else signals.push({ code: "new_recipient" });
  }

  if (completed.length >= MIN_HISTORY) {
    const typical = median(completed.map((p) => p.amount)) as Pesewas;
    if (amount >= UNUSUAL_FLOOR && amount >= typical * UNUSUAL_MULTIPLE) signals.push({ code: "unusual_amount", amount, typical });
  }

  const since = now.getTime() - RAPID_MINUTES * 60_000;
  // Payments actually sent (or on their way) in the last few minutes, this one included.
  const recent = history.filter((p) => (p.status === "successful" || p.status === "pending") && Date.parse(p.at) >= since).length + 1;
  if (recent >= RAPID_COUNT) signals.push({ code: "rapid_payments", count: recent, minutes: RAPID_MINUTES });

  if (hints.nameMismatch) signals.push({ code: "name_mismatch" });

  const level: RiskLevel = signals.some((s) => HIGH.has(s.code)) ? "high" : signals.length > 0 ? "caution" : "none";
  return { level, signals };
}

/**
 * Common scam patterns in the user's own request (English and Twi). Matched on
 * the device; only the code leaves it. Deliberately narrow: a false alarm
 * costs a tap, but a missed scam can cost everything.
 */
const PATTERNS: readonly [ScamPattern, RegExp][] = [
  // "He sent it to me by mistake, I'm sending it back" / "refund the wrong transfer"
  ["refund_mistake", /\b(by mistake|wrong(ly)? (sent|transfer(red)?|number)|sent .{0,20}mistake|send (it|the money) back|refund (him|her|them|it)|reverse (it|the money))\b|mfomso(ɔ|o)/i],
  // "I won a promo; pay to claim the prize"
  ["prize", /\b(won|winner|prize|promo(tion)?|lottery|jackpot|reward|claim (my|the) (money|prize|reward))\b|madi nkonim|nkonimdie/i],
  // "Customer care / MTN staff / the police told me to pay"
  ["impersonation", /\b(customer (care|service)|(mtn|telecel|at|bank|momo) (staff|official|agent|office) (said|told|asked|called)|told me to (send|pay)|asked me to (send|pay)|police (said|told|asked))\b/i],
  // "Double your money", "investment returns"
  ["investment", /\b(double (my|your|the) money|investment|invest|guaranteed (returns?|profit)|forex|crypto)\b/i],
  // "Pay to unlock my account / release my parcel / processing fee"
  ["unlock_fee", /\b(unlock|unblock|release) (my|the) (account|wallet|money|parcel|package|goods)|processing fee|clearance fee|registration fee\b/i],
];

export function scamPatternIn(text: string): ScamPattern | null {
  return PATTERNS.find(([, re]) => re.test(text))?.[0] ?? null;
}
