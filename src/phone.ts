/**
 * Ghanaian mobile phone number utilities.
 *
 * Ghana numbers are written nationally as 0XX XXX XXXX (10 digits) or
 * internationally as +233 XX XXX XXXX. The 9 digits after the leading 0 / 233
 * are the "national number". Mobile numbers start with 2 or 5 (e.g. 024, 055).
 *
 * Deliberately NOT included: guessing the network (MTN, Telecel, AT) from the
 * prefix. Numbers can be ported between networks, so the PRD requires a live
 * network lookup through an authorised provider instead (PRD §10, REC-04).
 */

export type PhoneError =
  | "empty"
  | "invalid_characters"
  | "too_short"
  | "too_long"
  | "not_ghana_mobile";

export type GhanaPhone = {
  /** International format: "+233558800487" */
  e164: string;
  /** National format without spaces: "0558800487" */
  national: string;
};

export type PhoneResult = { ok: true; phone: GhanaPhone } | { ok: false; error: PhoneError };

const NATIONAL_NUMBER_LENGTH = 9;

/**
 * Turn the many ways people write a Ghana number into one standard form.
 *
 * Accepts: "055 880 0487", "0558800487", "+233 55 880 0487", "233558800487",
 * "00233558800487", "+233 055 880 0487" (common mistake), "055-880-0487".
 */
export function normalizeGhanaPhone(input: string): PhoneResult {
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, error: "empty" };

  // Allow common separators; anything else (letters, symbols) is rejected.
  if (!/^\+?[\d\s\-.()]+$/.test(trimmed)) return { ok: false, error: "invalid_characters" };

  let digits = trimmed.replace(/\D/g, "");

  if (digits.startsWith("00233")) {
    digits = digits.slice(5);
  } else if (trimmed.startsWith("+")) {
    if (!digits.startsWith("233")) return { ok: false, error: "not_ghana_mobile" };
    digits = digits.slice(3);
  } else if (digits.startsWith("233") && digits.length > 10) {
    // "233558800487" without the plus. Shorter digit strings starting with 233
    // are treated as national numbers (e.g. 0233... with the 0 left off).
    digits = digits.slice(3);
  }

  // Drop the national leading 0 (also handles "+233 055...").
  if (digits.startsWith("0")) digits = digits.slice(1);

  if (digits.length < NATIONAL_NUMBER_LENGTH) return { ok: false, error: "too_short" };
  if (digits.length > NATIONAL_NUMBER_LENGTH) return { ok: false, error: "too_long" };
  if (!/^[25]/.test(digits)) return { ok: false, error: "not_ghana_mobile" };

  return { ok: true, phone: { e164: `+233${digits}`, national: `0${digits}` } };
}

/** "0558800487" style → "055 880 0487" for display or reading back. */
export function formatPhone(phone: GhanaPhone): string {
  const n = phone.national;
  return `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
}

/** Hide the middle digits for confirmation screens: "055 ••• 0487". */
export function maskPhone(phone: GhanaPhone): string {
  const n = phone.national;
  return `${n.slice(0, 3)} ••• ${n.slice(6)}`;
}
