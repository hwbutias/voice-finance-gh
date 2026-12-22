/**
 * Calling by voice ("Call Mum", "Call 024 123 4567", "Frɛ Ama"): the phone's dialer opens with the
 * number ready; the person presses call. The app never places a call by itself.
 */
import { normalizeGhanaPhone } from "../../../src/phone.js";

export type CallAsk = { national: string } | { name: string };

/** Who some words ask to call, or null. Never a USSD code ("dial *170#" is a menu, not a call). */
export function callIn(words: string): CallAsk | null {
  const m = /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:call|phone|ring|dial|frɛ|frE)\s+(?:up\s+)?(.+?)(?:\s+(?:for\s+me|now|please|right\s+now))*[.!?]*$/i.exec(words.trim());
  if (!m) return null;
  const who = m[1]!.trim();
  if (/[*#]/.test(who) || /^(?:me|back|later|it)\b/i.test(who)) return null;
  const digits = who.replace(/[\s-]/g, "");
  if (/^\+?\d{9,13}$/.test(digits)) {
    const phone = normalizeGhanaPhone(digits);
    return phone.ok ? { national: phone.phone.national } : null;
  }
  // Money words mean a payment, not a call ("phone 20 cedis to Ama" is not "call").
  if (/\b(?:cedis?|ghs|gh₵|airtime|credit|data|momo)\b|\d/i.test(who)) return null;
  const name = who.replace(/^(?:my|me|wo)\s+/i, (x) => x.toLowerCase()).trim();
  return name.length >= 2 && name.length <= 40 ? { name } : null;
}

/** "tel:0241234567" for the dialer. */
export const callLink = (national: string) => `tel:${national}`;
