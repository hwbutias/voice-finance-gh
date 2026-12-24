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

/**
 * "Same again": "send the same again", "repeat my last payment", "send Ama the same again",
 * "send the same to 024 123 4567". who: a name or number said, else null (the last send itself).
 */
export function repeatIn(words: string): { who: string | null } | null {
  const w = words.trim().replace(/[.!?]+$/, "");
  if (!/\bsame\s+again\b|\brepeat\s+(?:my|the)\s+last\b|\bsend\s+(?:\S+\s+){0,3}(?:the\s+)?same\b|\bdo\s+(?:it|that)\s+again\b|\bsane\s+bio\b/i.test(w)) return null;
  const to = /\bsame\s+(?:again\s+)?to\s+(.+)$/i.exec(w)?.[1] ?? /\bsend\s+(.+?)\s+(?:the\s+)?same\b/i.exec(w)?.[1] ?? null;
  const who = to?.replace(/^(?:to|my)\s+/i, "").trim() || null;
  return { who: who && !/^(?:it|that|the|money)$/i.test(who) ? who : null };
}

/** "tel:0241234567" for the dialer. */
export const callLink = (national: string) => `tel:${national}`;
