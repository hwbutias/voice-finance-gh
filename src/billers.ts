/**
 * Bills, airtime and data (PRD BILL-001).
 *
 * A demo biller catalogue and the rules for each biller: what reference it
 * needs (meter, customer or phone number), the amounts it accepts, data
 * bundles, and a stand-in for the biller's own account lookup. Real billers
 * come from the infrastructure partner (Kowri, Hubtel or Paystack: not decided),
 * so every biller here is marked demo: the biller names are real Ghanaian billers,
 * but every meter, customer, amount and token is made up.
 *
 * A bill payment travels through the same lifecycle as a transfer. Its
 * recipient is written "bill:<billerId>:<reference>" so the payment record
 * keeps exactly what was paid.
 *
 * IMG-001: merchants that take QR payments are billers too (category
 * "merchant"), reached by scanning their code (src/qr.ts), not from the list.
 * Their reference is the code's bill number, or the merchant's own ID. The
 * demo merchants are made up.
 */

import { cedis, pesewas, type Pesewas } from "./money.js";
import { maskPhone, normalizeGhanaPhone } from "./phone.js";
import { DEMO_QR_SCHEME } from "./qr.js";

export type BillCategory = "electricity" | "water" | "tv" | "internet" | "airtime" | "data" | "merchant";

export type Bundle = { id: string; label: string; price: Pesewas };

export type Biller = {
  id: string;
  name: string;
  category: BillCategory;
  /** prepaid: buy credit (a token comes back); postpaid: pay a bill; topup: airtime/data for a phone. */
  kind: "prepaid" | "postpaid" | "topup" | "merchant";
  /** What the reference is called on screen. */
  reference: "meter_number" | "customer_number" | "smartcard_number" | "phone_number" | "payment_reference";
  /** Digits only, this many (phone numbers are checked as Ghana numbers instead). */
  referenceDigits?: readonly [min: number, max: number];
  min: Pesewas;
  max: Pesewas;
  /** Data bundles: the amount is the bundle's price. */
  bundles?: readonly Bundle[];
  /** For airtime and data: the network the number must be on. */
  network?: "MTN" | "Telecel" | "AT";
  /** Merchants: the scheme and merchant ID their QR code carries. */
  qr?: { scheme: string; merchantId: string };
  demo: true;
};

const b = (biller: Omit<Biller, "demo">): Biller => ({ ...biller, demo: true });
const merchant = (id: string, name: string, merchantId: string): Biller =>
  b({ id, name, category: "merchant", kind: "merchant", reference: "payment_reference", min: cedis(1), max: cedis(5_000), qr: { scheme: DEMO_QR_SCHEME, merchantId } });

export const DEMO_BILLERS: readonly Biller[] = [
  b({ id: "ecg-prepaid", name: "ECG Prepaid", category: "electricity", kind: "prepaid", reference: "meter_number", referenceDigits: [11, 11], min: cedis(5), max: cedis(2_000) }),
  b({ id: "ecg-postpaid", name: "ECG Postpaid", category: "electricity", kind: "postpaid", reference: "customer_number", referenceDigits: [10, 12], min: cedis(1), max: cedis(5_000) }),
  b({ id: "ghana-water", name: "Ghana Water", category: "water", kind: "postpaid", reference: "customer_number", referenceDigits: [10, 12], min: cedis(1), max: cedis(5_000) }),
  b({ id: "dstv", name: "DStv", category: "tv", kind: "postpaid", reference: "smartcard_number", referenceDigits: [10, 10], min: cedis(1), max: cedis(2_000) }),
  b({ id: "surfline", name: "Surfline", category: "internet", kind: "postpaid", reference: "customer_number", referenceDigits: [8, 10], min: cedis(1), max: cedis(2_000) }),
  b({ id: "mtn-airtime", name: "MTN airtime", category: "airtime", kind: "topup", reference: "phone_number", network: "MTN", min: cedis(1), max: cedis(500) }),
  b({ id: "telecel-airtime", name: "Telecel airtime", category: "airtime", kind: "topup", reference: "phone_number", network: "Telecel", min: cedis(1), max: cedis(500) }),
  b({ id: "at-airtime", name: "AT airtime", category: "airtime", kind: "topup", reference: "phone_number", network: "AT", min: cedis(1), max: cedis(500) }),
  b({
    id: "mtn-data",
    name: "MTN data",
    category: "data",
    kind: "topup",
    reference: "phone_number",
    network: "MTN",
    min: cedis(1),
    max: cedis(500),
    bundles: [
      { id: "mtn-1gb", label: "1 GB · 30 days", price: cedis(10) },
      { id: "mtn-5gb", label: "5 GB · 30 days", price: cedis(40) },
      { id: "mtn-15gb", label: "15 GB · 30 days", price: cedis(100) },
    ],
  }),
  b({
    id: "telecel-data",
    name: "Telecel data",
    category: "data",
    kind: "topup",
    reference: "phone_number",
    network: "Telecel",
    min: cedis(1),
    max: cedis(500),
    bundles: [
      { id: "telecel-2gb", label: "2 GB · 30 days", price: cedis(15) },
      { id: "telecel-10gb", label: "10 GB · 30 days", price: cedis(60) },
    ],
  }),
  // IMG-001: made-up shops that take (DEMO) QR payments.
  merchant("merchant-esi-provisions", "Esi's Provisions, Madina", "804512"),
  merchant("merchant-kofi-chop-bar", "Kofi's Chop Bar, Osu", "804733"),
  merchant("merchant-good-health-pharmacy", "Good Health Pharmacy, Kumasi", "805120"),
];

/** The biller's own records, standing in for its account lookup (all fictional). */
const DEMO_BILL_ACCOUNTS: Readonly<Record<string, Record<string, { name: string; outstanding: Pesewas | null }>>> = {
  "ecg-prepaid": { "01234567890": { name: "Akua Asantewaa", outstanding: null }, "09876543210": { name: "Kofi Asante", outstanding: null } },
  "ecg-postpaid": { "0102030405": { name: "Akua Asantewaa", outstanding: pesewas(18_450) } },
  "ghana-water": { "2001234567": { name: "Akua Asantewaa", outstanding: pesewas(6_720) } },
  dstv: { "7012345678": { name: "A. Asantewaa", outstanding: cedis(165) } },
  surfline: { "55123456": { name: "Akua Asantewaa", outstanding: cedis(299) } },
};

/** Which network a demo number is on (from the provider's records, never guessed from the prefix). */
const DEMO_NUMBER_NETWORKS: Readonly<Record<string, Biller["network"]>> = {
  "+233244123456": "MTN",
  "+233558800487": "MTN",
  "+233241112233": "MTN",
  "+233201234567": "Telecel",
  "+233206000600": "Telecel",
  "+233265554433": "AT",
};

export type BillRecipient = { billerId: string; reference: string };

export const billRecipientId = (r: BillRecipient) => `bill:${r.billerId}:${r.reference}`;

export function parseBillRecipient(recipientId: string): BillRecipient | null {
  const match = /^bill:([a-z0-9-]+):(\+?\d+|[A-Za-z0-9-]{1,25})$/.exec(recipientId);
  return match ? { billerId: match[1]!, reference: match[2]! } : null;
}

export const findBiller = (id: string) => DEMO_BILLERS.find((x) => x.id === id) ?? null;

/** Shown instead of the full reference: phone numbers as usual, others by their last 4 digits. */
export function maskReference(biller: Biller, reference: string): string {
  if (biller.reference === "phone_number") {
    const phone = normalizeGhanaPhone(reference);
    return phone.ok ? maskPhone(phone.phone) : "•••";
  }
  return `••• ${reference.slice(-4)}`;
}

export type BillError = "unknown_biller" | "invalid_reference" | "account_not_found" | "wrong_network" | "amount_out_of_range" | "unknown_bundle";

export type CheckedReference = { ok: true; reference: string } | { ok: false; error: BillError; message: string };

/** Tidy and check a reference the user typed: digits for meters and customer numbers, a Ghana number for airtime. */
export function checkReference(biller: Biller, typed: string): CheckedReference {
  if (biller.reference === "payment_reference") {
    const ref = typed.trim();
    return /^[A-Za-z0-9-]{1,25}$/.test(ref) ? { ok: true, reference: ref } : { ok: false, error: "invalid_reference", message: "A payment reference is up to 25 letters, digits or dashes." };
  }
  if (biller.reference === "phone_number") {
    const phone = normalizeGhanaPhone(typed);
    return phone.ok ? { ok: true, reference: phone.phone.e164 } : { ok: false, error: "invalid_reference", message: "That doesn't look like a Ghana mobile number." };
  }
  const digits = typed.replace(/[\s-]/g, "");
  const [min, max] = biller.referenceDigits ?? [6, 20];
  if (!/^\d+$/.test(digits) || digits.length < min || digits.length > max) {
    const size = min === max ? `${min}` : `${min} to ${max}`;
    return { ok: false, error: "invalid_reference", message: `${biller.name} numbers are ${size} digits.` };
  }
  return { ok: true, reference: digits };
}

export type BillLookup = {
  billerId: string;
  reference: string;
  referenceMasked: string;
  /** The name the biller has on record (shown so the user can check it). Null for airtime to an unknown number. */
  customerName: string | null;
  /** Amount due on a postpaid bill; null when nothing is known. */
  outstanding: Pesewas | null;
};

/** BILL-03: what the biller has on record for this reference. */
export function lookupBill(billerId: string, typed: string): { ok: true; value: BillLookup } | { ok: false; error: BillError; message: string } {
  const biller = findBiller(billerId);
  if (!biller) return { ok: false, error: "unknown_biller", message: "That biller isn't available." };
  const checked = checkReference(biller, typed);
  if (!checked.ok) return checked;
  const reference = checked.reference;
  const base = { billerId, reference, referenceMasked: maskReference(biller, reference) };
  if (biller.reference === "phone_number") {
    const network = DEMO_NUMBER_NETWORKS[reference];
    if (network && network !== biller.network) {
      return { ok: false, error: "wrong_network", message: `That number is on ${network}, not ${biller.network}.` };
    }
    return { ok: true, value: { ...base, customerName: null, outstanding: null } };
  }
  // A merchant's registered name is the merchant itself (the provider checks it when paying).
  if (biller.kind === "merchant") return { ok: true, value: { ...base, customerName: biller.name, outstanding: null } };
  const record = DEMO_BILL_ACCOUNTS[billerId]?.[reference];
  if (!record) return { ok: false, error: "account_not_found", message: `${biller.name} has no account with that number.` };
  return { ok: true, value: { ...base, customerName: record.name, outstanding: record.outstanding } };
}

/** The amount to pay: a bundle's price, or a typed amount within the biller's limits. */
export function billAmount(biller: Biller, input: { amount?: Pesewas; bundleId?: string }): { ok: true; amount: Pesewas; bundle: Bundle | null } | { ok: false; error: BillError; message: string } {
  if (biller.bundles && input.bundleId !== undefined) {
    const bundle = biller.bundles.find((x) => x.id === input.bundleId);
    return bundle ? { ok: true, amount: bundle.price, bundle } : { ok: false, error: "unknown_bundle", message: "That bundle isn't available." };
  }
  if (biller.bundles) return { ok: false, error: "unknown_bundle", message: "Choose a bundle." };
  const amount = input.amount;
  if (amount === undefined || !Number.isSafeInteger(amount) || amount < biller.min || amount > biller.max) {
    return { ok: false, error: "amount_out_of_range", message: `${biller.name} accepts GH₵${biller.min / 100} to GH₵${biller.max / 100}.` };
  }
  return { ok: true, amount, bundle: null };
}

/**
 * DEMO prepaid token (BILL-07). A real token comes from the biller after it
 * confirms payment; this stand-in is derived from the payment so it is stable.
 */
export function demoToken(transactionId: string): string {
  let h = 2166136261;
  for (const ch of transactionId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  let digits = "";
  let x = h;
  while (digits.length < 20) {
    x = Math.imul(x ^ (x >>> 15), 2246822507) >>> 0;
    digits += String(x % 10);
  }
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** Words for the biller's reference, for messages and labels. */
export const REFERENCE_WORDS: Record<Biller["reference"], string> = {
  meter_number: "meter number",
  customer_number: "customer number",
  smartcard_number: "smartcard number",
  phone_number: "phone number",
  payment_reference: "payment reference",
};

/** IMG-001: the merchant a scanned code pays, if it is one we support. */
export const merchantForQr = (scheme: string, merchantId: string): Biller | null =>
  DEMO_BILLERS.find((x) => x.qr?.scheme === scheme && x.qr.merchantId === merchantId) ?? null;

/** Fictional numbers to try in the demo. */
export const DEMO_REFERENCES: Readonly<Record<string, string>> = {
  "ecg-prepaid": "0123 4567 890",
  "ecg-postpaid": "0102 0304 05",
  "ghana-water": "2001 2345 67",
  dstv: "7012 3456 78",
  surfline: "5512 3456",
  "mtn-airtime": "024 412 3456",
  "telecel-airtime": "020 123 4567",
  "at-airtime": "026 555 4433",
  "mtn-data": "024 412 3456",
  "telecel-data": "020 123 4567",
};

/** Words people use for a biller or its kind of bill. */
const BILLER_WORDS: ReadonlyArray<[RegExp, (b: Biller) => boolean]> = [
  [/\bprepaid\b/i, (b) => b.id === "ecg-prepaid"],
  [/\bpostpaid\b/i, (b) => b.id === "ecg-postpaid"],
  [/\b(ecg|light|electricity|power)\b/i, (b) => b.category === "electricity"],
  [/\b(water|gwcl)\b/i, (b) => b.category === "water"],
  [/\b(dstv|tv|television|cable)\b/i, (b) => b.category === "tv"],
  [/\b(internet|wifi|broadband|surfline)\b/i, (b) => b.category === "internet"],
];

/**
 * The billers a spoken or typed name could mean ("internet", "light", "ECG
 * prepaid"). Several results mean the user must choose; none means unknown.
 */
export function billersMatching(words: string): Biller[] {
  const exact = DEMO_BILLERS.filter((b) => b.name.toLowerCase() === words.trim().toLowerCase());
  if (exact.length > 0) return exact;
  for (const [pattern, matches] of BILLER_WORDS) {
    if (pattern.test(words)) return DEMO_BILLERS.filter(matches);
  }
  return [];
}
