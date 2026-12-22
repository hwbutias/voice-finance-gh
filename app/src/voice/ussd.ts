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
 * Telecel Cash and AT Money (src/rails/catalog/ghana_ussd_catalog.json, checked 19 Dec 2026):
 * - Telecel Cash is *110#; its send steps (Send Money → Telecel Cash User → number → amount →
 *   reference → PIN) are on telecel.com.gh/personal/telecel-cash/free-p2p/. Data bundles *700#
 *   (support.telecel.com.gh). No airtime-balance code was confirmed, so none is offered.
 * - AT Money is *110# (at.com.gh/airteltigo-money/home); AT doesn't publish its menu steps, so the
 *   person follows AT's menu with the details shown. Bundles *111#, balance *504# (at.com.gh).
 * - Filling in the menu by itself (Android) stays MTN-only until tried on Telecel and AT phones:
 *   for those, the phone dials the code and the person goes through the menu.
 * A web page can't dial by itself or drive the menu: the person taps the button, then presses
 * call. iPhones may not open codes with * and # from a web page; then the code is shown to dial.
 */

import type { Pesewas } from "../../../src/money.js";

export type UssdPurpose = "send" | "balance" | "momo" | "airtime_balance" | "data" | "mashup" | "bill" | "bank_send" | "bank_balance" | "cash_out" | "cash_in" | "loan" | "airtime";

/** The network the person's mobile money is on. */
export type MomoNetwork = "mtn" | "telecel" | "at";
export const MOMO_NETWORKS: readonly MomoNetwork[] = ["mtn", "telecel", "at"];

export type UssdHandoff = {
  code: string;
  purpose: UssdPurpose;
  /** Only for "send": what to type in the network's menu. */
  send: { amount: Pesewas; national: string; reference: string | null } | null;
  /** Only for "bill": who it's for and what to type, as the person said them. */
  bill?: { biller: string | null; account: string | null; amount: Pesewas | null };
  /** Only for "cash_out" and "cash_in": the amount, if said. */
  cash?: { amount: Pesewas | null };
  /** Only for "bank_send" and "bank_balance": the person's own bank's menu, and what to type. */
  bank?: { id: string; name: string; source: "official" | "press" | "third_party"; transfer: { toBank: string; account: string; amount: Pesewas } | null };
  /** Whose menu; missing means MTN (hand-offs made before other networks existed). */
  network?: MomoNetwork;
  /** Only for "airtime": how much, and the number to top up (null: the person's own). */
  airtime?: { amount: Pesewas; national: string | null };
  /** The same payment was started this many minutes ago (duplicate protection): said on the confirm card. */
  repeatOf?: number;
  /** Only for "data": the bundle the person named ("1GB", "weekly"), chosen on the network's own list. */
  choice?: string[];
};

/**
 * The bundle named in a request ("buy 1GB data", "1.5 gig weekly bundle"), in the forms the
 * network's menu writes it. Only what the person said: no bundle list or price is assumed.
 */
export function bundleChoice(words: string): string[] {
  const out: string[] = [];
  const size = /(\d+(?:\.\d+)?)\s*(gb|gig|gigs|gigabytes?|mb|megabytes?)\b/i.exec(words);
  if (size) {
    const unit = /^m/i.test(size[2]!) ? "MB" : "GB";
    out.push(`${size[1]}${unit}`, `${size[1]} ${unit}`);
  }
  const period = /\b(daily|weekly|monthly|night|midnight|kokrokoo|social media|video)\b/i.exec(words);
  if (period) out.push(period[1]!.replace(/^\w/, (c) => c.toUpperCase()));
  return out;
}

/** Each network's confirmed codes; a purpose missing here isn't offered on that network. */
const CODES: Record<MomoNetwork, Partial<Record<UssdPurpose, string>>> = {
  // Loans: MTN *170# → Financial Services → Loans (help-center.mtn.com.gh); AT through *110# (AT's
  // speed-loan terms). Telecel publishes no MoMo loan, so none is offered.
  // Airtime balance: MTN and Telecel *124# were given by the owner (customers of both); AT *504# (at.com.gh FAQ).
  // Buying airtime with MoMo: from each network's MoMo menu (the phone picks the airtime option by its words).
  mtn: { send: "*170#", balance: "*170#", momo: "*170#", airtime_balance: "*124#", data: "*138#", mashup: "*567#", bill: "*170#", cash_out: "*170#", cash_in: "*170#", loan: "*170#", airtime: "*170#" },
  telecel: { send: "*110#", balance: "*110#", momo: "*110#", airtime_balance: "*124#", data: "*700#", bill: "*110#", cash_out: "*110#", cash_in: "*110#", airtime: "*110#" },
  at: { send: "*110#", balance: "*110#", momo: "*110#", airtime_balance: "*504#", data: "*111#", bill: "*110#", cash_out: "*110#", cash_in: "*110#", loan: "*110#", airtime: "*110#" },
};

export function ussdCode(purpose: UssdPurpose, network: MomoNetwork = "mtn"): string {
  return CODES[network][purpose] ?? CODES[network].momo!;
}

/** Whether this network has a confirmed code for it (Telecel: no airtime-balance code; Mashup is MTN's). */
export function ussdAvailable(purpose: UssdPurpose, network: MomoNetwork): boolean {
  return CODES[network][purpose] !== undefined;
}

/** The names people use: "MTN MoMo", "Telecel Cash" (once Vodafone Cash), "AT Money" (once AirtelTigo Money). */
export function networkName(network: MomoNetwork | undefined, long = false): string {
  const n = network ?? "mtn";
  if (n === "telecel") return long ? "Telecel Cash" : "Telecel";
  if (n === "at") return long ? "AT Money" : "AT";
  return long ? "MTN MoMo" : "MTN";
}

/** A network the person named: "Telecel", "Vodafone", "AT", "AirtelTigo", "MTN". Null if none or several. */
export function networkIn(words: string): MomoNetwork | null {
  const w = words.toLowerCase();
  const found = new Set<MomoNetwork>();
  if (/\bmtn\b/.test(w)) found.add("mtn");
  if (/\b(telecel|vodafone|voda)\b/.test(w)) found.add("telecel");
  if (/\b(airtel\s?tigo|airtel|tigo)\b|\bat money\b|^\s*at\s*$|\b(?:on|is|use|using|to|with)\s+at\b(?!\s*\d)|\bat\s+(?:money|cash|network|sim)\b/.test(w)) found.add("at");
  return found.size === 1 ? [...found][0]! : null;
}

/**
 * MTN's wording, for another network: "MTN MoMo" → "Telecel Cash", "MTN" → "Telecel", and
 * MTN's own code → the network's. Every screen and reply written for MTN reads right for the
 * person's own network without a second copy of each sentence.
 */
export function forNetwork(text: string, network: MomoNetwork | undefined): string {
  if (!network || network === "mtn") return text;
  return text
    .replace(/\bMTN MoMo\b/g, networkName(network, true))
    .replace(/\bMTN\b/g, networkName(network))
    .replace(/\*170#/g, ussdCode("momo", network))
    .replace(/star 1 7 0 hash/g, `star ${[...ussdCode("momo", network).replace(/[*#]/g, "")].join(" ")} hash`);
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
  if (/\b(momo|mobile money) menu\b|\*170#|\*110#/.test(w)) return "momo";
  // "I need a loan", "borrow 100", "QwikLoan", "repay my loan": the network's own loan menu.
  if (/\b(loans?|borrow|qwik\s?loan|xpress\s?loan|ahomka|speed\s?loan)\b/.test(w)) return "loan";
  return null;
}


/** A set of screen words written for MTN, read for another network (every string and every function's result). */
export function stringsForNetwork<T>(words: T, network: MomoNetwork | undefined): T {
  if (!network || network === "mtn") return words;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return forNetwork(v, network);
    if (typeof v === "function") return (...args: unknown[]) => walk((v as (...a: unknown[]) => unknown)(...args));
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(words) as T;
}

let networkThisVisit: MomoNetwork | null = null;

/** The person's network, remembered on this phone only (it never leaves the device). */
export const savedNetwork = {
  get(): MomoNetwork | null {
    try {
      const v = localStorage.getItem("momoNetwork");
      return v === "mtn" || v === "telecel" || v === "at" ? v : networkThisVisit;
    } catch {
      return networkThisVisit;
    }
  },
  set(network: MomoNetwork): void {
    networkThisVisit = network;
    try {
      localStorage.setItem("momoNetwork", network);
    } catch {
      // Private mode: asked again next time.
    }
  },
};
