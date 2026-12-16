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
 * Account-takeover signs (part 2), from the app's own security records:
 *
 *   new_device           this phone signed in less than a day ago            caution
 *   failed_sign_ins      ...after several wrong sign-in codes                 high
 *   recent_declines      approvals were declined on the provider's prompt    high
 *
 * Three declined approvals in half an hour pause sending for 30 minutes
 * (an "automatic pause", see shouldAutoPause): someone may be trying payments
 * without the PIN. The user can also pause sending themselves.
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
  | { code: "scam_words"; pattern: ScamPattern }
  | { code: "new_device"; hours: number }
  | { code: "failed_sign_ins"; count: number }
  | { code: "recent_declines"; count: number; minutes: number };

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

/**
 * What the app's security records say about this sign-in (API only; the
 * browser demo has no sign-in). newDeviceHours: how long ago this phone signed
 * in, when the user had signed in elsewhere before (null otherwise).
 * failedSignIns: wrong codes in the hour before this phone signed in.
 * declines: approvals declined on the provider's prompt in the last DECLINE_MINUTES.
 */
export type SecurityContext = { newDeviceHours: number | null; failedSignIns: number; declines: number };
export const NO_SECURITY_SIGNS: SecurityContext = { newDeviceHours: null, failedSignIns: 0, declines: 0 };

export const NEW_DEVICE_HOURS = 24;
export const FAILED_SIGN_INS = 3;
export const DECLINE_MINUTES = 30;
/** Declines that add a warning, and that pause sending. */
export const DECLINE_WARN = 2;
export const DECLINE_PAUSE = 3;
export const AUTO_PAUSE_MINUTES = 30;

/** Pause sending after DECLINE_PAUSE declined approvals within DECLINE_MINUTES. */
export function shouldAutoPause(declinesInWindow: number): boolean {
  return declinesInWindow >= DECLINE_PAUSE;
}

/** How long the user's own pause lasts. */
export const PAUSE_DURATIONS = ["1h", "24h", "until_resumed"] as const;
export type PauseDuration = (typeof PAUSE_DURATIONS)[number];
export function pauseEnds(duration: PauseDuration, now: Date): string | null {
  if (duration === "until_resumed") return null;
  return new Date(now.getTime() + (duration === "1h" ? 1 : 24) * 3_600_000).toISOString();
}

/** Sending money is paused: by the user, or automatically after takeover signs. */
export type Pause = { id: string; kind: "self" | "automatic"; reason: "user_request" | "repeated_declines"; startedAt: string; endsAt: string | null };

export const LARGE_TO_NEW: Pesewas = cedis(1_000);
/** "Unusual" needs at least this many completed payments to compare with, ... */
export const MIN_HISTORY = 3;
/** ... and this many times their median, and at least this much. */
export const UNUSUAL_MULTIPLE = 3;
export const UNUSUAL_FLOOR: Pesewas = cedis(500);
/** This many payments (this one included) within RAPID_MINUTES. */
export const RAPID_COUNT = 3;
export const RAPID_MINUTES = 10;

const HIGH: ReadonlySet<RiskSignal["code"]> = new Set(["large_new_recipient", "unusual_amount", "rapid_payments", "scam_words", "failed_sign_ins", "recent_declines"]);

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
  security?: SecurityContext;
}): RiskAssessment {
  const { recipientId, amount, now, history, hints } = input;
  const security = input.security ?? NO_SECURITY_SIGNS;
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

  if (security.declines >= DECLINE_WARN) signals.push({ code: "recent_declines", count: security.declines, minutes: DECLINE_MINUTES });
  if (security.newDeviceHours !== null && security.newDeviceHours < NEW_DEVICE_HOURS) {
    if (security.failedSignIns >= FAILED_SIGN_INS) signals.push({ code: "failed_sign_ins", count: security.failedSignIns });
    else signals.push({ code: "new_device", hours: security.newDeviceHours });
  }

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
