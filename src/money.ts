/**
 * Money utilities.
 *
 * Every amount is held as a whole number of pesewas (GH₵1.00 = 100 pesewas).
 * Floating-point numbers are never used for money (PRD §29): 0.1 + 0.2 is not
 * exactly 0.3 in floating point, and that kind of error is unacceptable for money.
 */

/**
 * A whole number of pesewas. The "brand" makes TypeScript reject plain numbers,
 * so a value can only become Pesewas by going through the checks below.
 * Pesewas may be negative (e.g. a balance minus an amount), but parsed
 * user input is never negative.
 */
export type Pesewas = number & { readonly __brand: "Pesewas" };

export type ParseMoneyError =
  | "empty"
  | "negative"
  | "too_many_decimals"
  | "invalid_format"
  | "too_large";

export type ParseMoneyResult =
  | { ok: true; pesewas: Pesewas }
  | { ok: false; error: ParseMoneyError };

/** Create Pesewas from a number, rejecting anything that is not a safe whole number. */
export function pesewas(value: number): Pesewas {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Pesewas must be a safe whole number, got ${value}`);
  }
  return value as Pesewas;
}

export const ZERO = pesewas(0);

/** Whole cedis to pesewas, e.g. cedis(100) is 10 000 pesewas. */
export function cedis(wholeCedis: number): Pesewas {
  if (!Number.isSafeInteger(wholeCedis)) {
    throw new RangeError(`cedis() takes a whole number, got ${wholeCedis}`);
  }
  return pesewas(wholeCedis * 100);
}

export function add(a: Pesewas, b: Pesewas): Pesewas {
  return pesewas(a + b);
}

export function subtract(a: Pesewas, b: Pesewas): Pesewas {
  return pesewas(a - b);
}

/** Currency words and symbols users may type or speak around an amount. */
const CURRENCY_MARKERS = /gh₵|gh¢|ghs|ghc|₵|¢|cedis|cedi/g;

/** Digits with optional correct thousands commas, then up to any decimals (checked later). */
const AMOUNT_PATTERN = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/;

/**
 * Parse a typed amount in cedis into pesewas, without using floating point.
 *
 * Accepts: "100", "100.5", "1,000.50", "GH₵1,000", "GHS 250", "₵50", "100 cedis".
 * Rejects: "", "-5", "10.555", "1,00", "abc".
 *
 * Spoken number words ("one hundred", Twi "ɔha") are not handled here;
 * that belongs to the assistant's language step.
 */
export function parseCedis(input: string): ParseMoneyResult {
  const cleaned = input.trim().toLowerCase().replace(CURRENCY_MARKERS, "").replace(/\s+/g, "");

  if (cleaned === "") return { ok: false, error: "empty" };
  if (cleaned.startsWith("-")) return { ok: false, error: "negative" };

  const match = AMOUNT_PATTERN.exec(cleaned);
  if (!match) return { ok: false, error: "invalid_format" };

  const wholePart = (match[1] ?? "").replace(/,/g, "");
  const fractionPart = match[2] ?? "";
  if (fractionPart.length > 2) return { ok: false, error: "too_many_decimals" };

  const whole = Number(wholePart);
  const fraction = Number(fractionPart.padEnd(2, "0"));
  const total = whole * 100 + fraction;
  if (!Number.isSafeInteger(total)) return { ok: false, error: "too_large" };

  return { ok: true, pesewas: total as Pesewas };
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Format pesewas for display: 100050 → "GH₵1,000.50", -500 → "-GH₵5.00". */
export function formatCedis(amount: Pesewas): string {
  const sign = amount < 0 ? "-" : "";
  const absolute = Math.abs(amount);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  return `${sign}GH₵${groupThousands(String(whole))}.${String(fraction).padStart(2, "0")}`;
}
