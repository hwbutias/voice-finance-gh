/**
 * IMG-001 part 2: find a bill's biller, reference and amount in its text (an SMS
 * or email bill the user pastes). Fixed rules, no AI and no OCR service.
 *
 * The text is untrusted data: nothing in it is followed. It can only suggest
 * which biller, reference and amount to fill in; the user checks every field,
 * the biller checks the reference, and the payment goes to the biller, never
 * to a phone number written in the text.
 */
import { billersMatching, checkReference, DEMO_BILLERS, type Biller } from "./billers.js";
import { parseCedis, type Pesewas } from "./money.js";
import { normalizeGhanaPhone } from "./phone.js";

export const MAX_BILL_TEXT = 2000;

/** Bills can come from these; airtime and data aren't billed. */
export const BILLED_CATEGORIES: ReadonlySet<string> = new Set(["electricity", "water", "tv", "internet", "merchant"]);
const BILLED = BILLED_CATEGORIES;

export type BillField = "biller" | "reference" | "amount";
export type BillTextNote =
  /** More than one amount and none is labelled as the amount due. */
  | "several_amounts"
  /** A reference was found but isn't the right form for that biller. */
  | "reference_invalid"
  /** The text asks for money to go to a phone number: bills are paid to the biller. */
  | "asks_to_send_to_phone";

export type BillDetails = {
  billerId: string | null;
  /** When the text fits several billers (e.g. "ECG" without prepaid or postpaid). */
  billerOptions: string[];
  reference: string | null;
  amount: Pesewas | null;
  missing: BillField[];
  notes: BillTextNote[];
};

const clean = (text: string) =>
  text
    .slice(0, MAX_BILL_TEXT)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, " ");

const CURRENCY = String.raw`(?:GH₵|GH¢|GHS|GHC|GH\s?C|¢|₵)`;
const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
const LABELLED_AMOUNT = new RegExp(String.raw`\b(?:amount\s+due|total\s+due|balance\s+due|amount\s+payable|total\s+payable|amount|total|balance|outstanding|arrears)\b\s*(?:is|of)?\s*[:=\-]?\s*${CURRENCY}?\s*${NUMBER}(?:\s*cedis?)?`, "gi");
const CURRENCY_AMOUNT = new RegExp(String.raw`${CURRENCY}\s*${NUMBER}|${NUMBER}\s*(?:cedis?|ghs)\b`, "gi");
const LABELLED_REFERENCE =
  /\b(?:meter|account|acct|customer|smart\s?card|iuc|invoice|bill|ref(?:erence)?)\s*(?:no\.?|number|num|#)?\s*[:=\-#]?\s*([A-Za-z0-9][A-Za-z0-9 \-]{0,40})/gi;
const SEND_TO_PHONE = /\b(?:send|transfer|pay|momo|mobile\s+money|cash\s?out)\b[^.\n]{0,40}?(\+?233[\s-]?\d[\d\s-]{7,12}|0[2357]\d[\d\s-]{7,10})/i;

const amountOf = (text: string): Pesewas | null => {
  const r = parseCedis(text);
  return r.ok && r.pesewas > 0 ? r.pesewas : null;
};

function findAmount(text: string): { amount: Pesewas | null; several: boolean } {
  const labelled = [...text.matchAll(LABELLED_AMOUNT)].map((m) => amountOf(m[1]!)).filter((x): x is Pesewas => x !== null);
  // "Amount due" beats a plain "amount"; otherwise the first labelled one.
  const due = [...text.matchAll(LABELLED_AMOUNT)].find((m) => /due|payable/i.test(m[0]));
  if (due) return { amount: amountOf(due[1]!), several: false };
  if (new Set(labelled).size === 1) return { amount: labelled[0]!, several: false };
  if (labelled.length > 1) return { amount: null, several: true };
  const plain = [...new Set([...text.matchAll(CURRENCY_AMOUNT)].map((m) => amountOf(m[1] ?? m[2]!)).filter((x): x is Pesewas => x !== null))];
  if (plain.length === 1) return { amount: plain[0]!, several: false };
  return { amount: null, several: plain.length > 1 };
}

function findBillers(text: string): Biller[] {
  const lower = text.toLowerCase();
  const billed = DEMO_BILLERS.filter((b) => BILLED.has(b.category));
  // A biller's own name ("Ghana Water", "Kofi's Chop Bar") is the strongest sign.
  const named = billed.filter((b) => lower.includes(b.name.split(",")[0]!.toLowerCase()));
  if (named.length > 0) return named;
  return billersMatching(text).filter((b) => BILLED.has(b.category));
}

/** The reference for a biller: a labelled one first, otherwise the one number of the right length. */
function findReference(text: string, biller: Biller | null): { reference: string | null; invalid: boolean } {
  const labelled = [...text.matchAll(LABELLED_REFERENCE)].map((m) => m[1]!);
  const shape = (raw: string): string | null => {
    if (!biller) return raw.match(/^[A-Za-z0-9-]+/)?.[0] ?? null;
    if (biller.reference === "payment_reference") return raw.match(/^[A-Za-z0-9-]{1,25}/)?.[0] ?? null;
    const digits = raw.match(/^\d[\d -]*/)?.[0]?.trim();
    return digits ?? null;
  };
  let sawNumber = false;
  for (const raw of labelled) {
    const ref = shape(raw);
    // A reference has a digit in it: "bill is ready" names no reference.
    if (!ref || !/\d/.test(ref)) continue;
    sawNumber = true;
    if (!biller) return { reference: ref, invalid: false };
    const checked = checkReference(biller, ref);
    if (checked.ok) return { reference: ref.trim(), invalid: false };
  }
  if (biller?.referenceDigits) {
    const [min, max] = biller.referenceDigits;
    const runs = [...text.matchAll(/(?<![\d.,])\d[\d -]{6,16}\d(?![\d.,])/g)]
      .map((m) => m[0])
      .filter((run) => {
        const digits = run.replace(/[\s-]/g, "");
        if (digits.length < min || digits.length > max) return false;
        // A phone number in the text is never a bill reference.
        return !(digits.length === 10 && /^0[2357]/.test(digits) && normalizeGhanaPhone(digits).ok);
      });
    const distinct = [...new Set(runs.map((r) => r.replace(/[\s-]/g, "")))];
    if (distinct.length === 1) return { reference: runs[0]!.trim(), invalid: false };
  }
  return { reference: null, invalid: sawNumber && biller !== null };
}

export function extractBillDetails(raw: string): BillDetails {
  const text = clean(raw);
  const billers = findBillers(text);
  const biller = billers.length === 1 ? billers[0]! : null;
  const { reference, invalid } = findReference(text, biller);
  const found = findAmount(text);
  const suspicious = SEND_TO_PHONE.test(text);
  // A text that asks for money to go to a phone number doesn't get to set the amount either.
  const amount = suspicious ? null : found.amount;
  const notes: BillTextNote[] = [];
  if (found.several && !suspicious) notes.push("several_amounts");
  if (invalid) notes.push("reference_invalid");
  if (suspicious) notes.push("asks_to_send_to_phone");
  const missing: BillField[] = [];
  if (!biller) missing.push("biller");
  if (!reference) missing.push("reference");
  if (amount === null) missing.push("amount");
  return { billerId: biller?.id ?? null, billerOptions: billers.length > 1 ? billers.map((b) => b.id) : [], reference, amount, missing, notes };
}
