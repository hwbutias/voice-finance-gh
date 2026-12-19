/**
 * Sending money and other tasks with the person's own MTN menu (USSD), while no payment partner
 * is connected. The app never moves money here: it opens the phone's dialer at the code, shows the
 * details to type, and the person follows MTN's own prompts and types their PIN on MTN's screen.
 *
 * Sources (read 19 Dec 2026):
 * - *170# is MTN MoMo's menu: mtn.com.gh ("dialling *170#", "Dial *170# and follow the prompts").
 *   The send steps (Transfer Money, MoMo User, number, confirm number, amount, reference, PIN)
 *   are MTN's help centre article "How do I send money to another MTN MoMo user?".
 * - *124# (airtime balance), *138# (data bundles) and *567# (Mashup) were given by the product
 *   owner, an MTN customer; they aren't listed on mtn.com.gh. They only open MTN's menu.
 *
 * Telecel Cash and AT Money: no official menu steps found yet, so they aren't offered.
 * A web page can't dial by itself or drive the menu: the person taps the button, then presses
 * call. iPhones may not open codes with * and # from a web page; then the code is shown to dial.
 */

import type { Pesewas } from "../../../src/money.js";

export type UssdPurpose = "send" | "balance" | "momo" | "airtime_balance" | "data" | "mashup";

export type UssdHandoff = {
  code: string;
  purpose: UssdPurpose;
  /** Only for "send": what to type in MTN's menu. */
  send: { amount: Pesewas; national: string; reference: string | null } | null;
};

export function ussdCode(purpose: UssdPurpose): string {
  switch (purpose) {
    case "airtime_balance":
      return "*124#";
    case "data":
      return "*138#";
    case "mashup":
      return "*567#";
    default:
      return "*170#";
  }
}

/** An Android phone: the only place a web page can open the dialer with a * and # code. */
export function onAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/** An iPhone or iPad (iPads can report themselves as a Mac with a touch screen). */
export function onIphone(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1);
}

/** A phone or tablet of any kind (a computer has no dialer to open). */
export function onPhone(): boolean {
  if (typeof navigator === "undefined") return false;
  const hint = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile;
  return hint === true || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** The dialer link: "#" must be written %23 or the browser cuts the code there. */
export function telLink(code: string): string {
  return `tel:${code.replace(/#/g, "%23")}`;
}

/**
 * Requests that only MTN's own menus can answer, recognised before the assistant (which would
 * read "airtime balance" as the Mobile Money balance). English and Twi. Null for anything else.
 */
export function ussdShortcut(words: string): UssdPurpose | null {
  const w = words.toLowerCase();
  if (/\bmash\s?up\b/.test(w)) return "mashup";
  if (/\b(airtime|credit)\b.*(balance|left|remaining|remain|sɛn|dodoɔ)/.test(w) || /\b(balance|how much)\b.*\b(airtime|credit)\b/.test(w)) return "airtime_balance";
  if (/\bcheck (my )?(airtime|credit)\b/.test(w)) return "airtime_balance";
  if (/\b(momo|mobile money) menu\b|\*170#/.test(w)) return "momo";
  return null;
}
