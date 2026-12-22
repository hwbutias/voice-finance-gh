/**
 * The words read from a photo of a bill (on the phone, see scanBillPhoto) → who to pay, the
 * account or meter number, and the amount due. Only what is clearly labelled on the bill is
 * taken: nothing is guessed. What's missing is asked for, and the person checks it all before
 * the network's menu opens; the PIN is typed by them on the network's screen.
 */

export type ReadBill = { biller: string | null; account: string | null; amountMinor: number | null };

/** Ghana billers whose bills people pay with mobile money (names as printed on the bills). */
const BILLERS: Array<[RegExp, string]> = [
  [/\b(?:ECG|Electricity\s+Company\s+of\s+Ghana)\b/i, "ECG"],
  [/\bNEDCo\b|Northern\s+Electricity/i, "NEDCo"],
  [/\b(?:Ghana\s+Water|GWCL|GWL)\b/i, "Ghana Water"],
  [/\bDStv\b/i, "DStv"],
  [/\bGOtv\b/i, "GOtv"],
  [/\bStar\s?Times\b/i, "StarTimes"],
  [/\bSurfline\b/i, "Surfline"],
  [/\bTelecel\b.*\b(?:broadband|fibre|fiber|home)\b/i, "Telecel broadband"],
  [/\bNHIS\b|National\s+Health\s+Insurance/i, "NHIS"],
];

const ACCOUNT_LABEL =
  /\b(?:account\s*(?:no\.?|number|#|num)|acc(?:t|ount)?\s*(?:no\.?|#)|meter\s*(?:no\.?|number|#)|customer\s*(?:no\.?|number|id|#)|smart\s?card\s*(?:no\.?|number|#)?|iuc\s*(?:no\.?|number)?|contract\s*(?:no\.?|number|account)|service\s*(?:no\.?|number))\s*[:.\-]?\s*([A-Z0-9][A-Z0-9 \-]{3,24}[A-Z0-9])/i;

const AMOUNT_LABEL =
  /\b(?:total\s+amount\s+(?:due|payable)|amount\s+(?:due|payable|to\s+pay)|total\s+(?:due|payable)|balance\s+(?:due|payable)|net\s+payable|amount\s+owed|outstanding(?:\s+balance)?)\b[^\d\n]{0,12}((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i;

function toMinor(text: string): number | null {
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 100_000) return null;
  return Math.round(n * 100);
}

export function readBill(text: string): ReadBill {
  const flat = text.replace(/\r/g, "");
  const biller = BILLERS.find(([re]) => re.test(flat))?.[1] ?? null;

  let account: string | null = null;
  const acc = ACCOUNT_LABEL.exec(flat);
  if (acc?.[1]) {
    // One line only, and it must carry digits (a label next to a word isn't a number).
    const value = acc[1].split("\n")[0]!.replace(/[\s-]+/g, "").toUpperCase();
    if (/\d{4,}/.test(value) && value.length <= 20) account = value;
  }

  return { biller, account, amountMinor: amountDue(flat) };
}

/** The amount to pay: a labelled total, else the only cedi amount on the page. */
function amountDue(flat: string): number | null {
  const due = AMOUNT_LABEL.exec(flat) ?? /\b(?:total|amount|grand\s+total)\b[^\d\n]{0,12}((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i.exec(flat);
  const labelled = due?.[1] ? toMinor(due[1]) : null;
  if (labelled !== null) return labelled;
  const all = [...flat.matchAll(/(?:GH[S₵¢C]|₵|¢)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/gi)].map((m) => toMinor(m[1]!)).filter((x): x is number => x !== null);
  const unique = [...new Set(all)];
  return unique.length === 1 ? unique[0]! : null;
}

/**
 * A receipt, invoice or payment request (not a utility bill): who to pay and how much.
 * A MoMo number that is labelled ("MoMo: 024…", "Pay to 024…"), or the only mobile number on it;
 * or a MoMo Pay merchant ID. Null when neither is clearly there: nothing is guessed.
 */
export type ReadPayment =
  | { to: "number"; national: string; amountMinor: number | null; reference: string | null }
  | { to: "merchant"; merchant: string; amountMinor: number | null; reference: string | null };

const MOBILE = /(?<!\d)(?:\+?233[\s-]?|0)([25]\d)[\s-]?(\d{3})[\s-]?(\d{4})(?!\d)/g;
const LABELLED_MOBILE =
  /\b(?:momo|mobile\s+money|pay(?:ment)?\s+to|send\s+(?:money\s+)?to|wallet|momo\s+(?:no\.?|number)|telecel\s+cash|at\s+money|mtn)\b[^\d\n]{0,20}((?:\+?233[\s-]?|0)[25]\d[\s-]?\d{3}[\s-]?\d{4})(?!\d)/i;
const MERCHANT = /\b(?:merchant|momo\s*pay|momopay)\s*(?:id|code|no\.?|number|#)?\s*[:.\-]?\s*(\d{4,10})\b/i;
const REFERENCE = /\b(?:invoice|receipt|ref(?:erence)?|order)\s*(?:no\.?|number|#|id)?\s*[:.\-]?\s*([A-Z0-9][A-Z0-9\-\/]{1,18})\b/i;

const national = (m: string) => `0${m.replace(/\D/g, "").replace(/^(?:233|0)/, "")}`;

export function readPayment(text: string): ReadPayment | null {
  const flat = text.replace(/\r/g, "");
  const amountMinor = amountDue(flat);
  const ref = REFERENCE.exec(flat)?.[1] ?? null;
  const reference = ref && /\d/.test(ref) ? ref.toUpperCase() : null;
  const merchant = MERCHANT.exec(flat)?.[1];
  if (merchant) return { to: "merchant", merchant, amountMinor, reference };
  const labelled = LABELLED_MOBILE.exec(flat)?.[1];
  if (labelled) return { to: "number", national: national(labelled), amountMinor, reference };
  const all = [...new Set([...flat.matchAll(MOBILE)].map((m) => `0${m[1]}${m[2]}${m[3]}`))];
  return all.length === 1 ? { to: "number", national: all[0]!, amountMinor, reference } : null;
}

/** The request the assistant checks and confirms as usual: "Pay ECG 120.50 cedis for meter 0123456789". */
export function billRequest(bill: ReadBill): string | null {
  if (!bill.biller && !bill.account && bill.amountMinor === null) return null;
  const parts = [`Pay ${bill.biller ?? "my"} bill`];
  if (bill.amountMinor !== null) parts.push(`${(bill.amountMinor / 100).toFixed(bill.amountMinor % 100 ? 2 : 0)} cedis`);
  if (bill.account) parts.push(`for ${bill.biller === "ECG" || bill.biller === "NEDCo" ? "meter" : "account"} ${bill.account}`);
  return parts.join(" ");
}
