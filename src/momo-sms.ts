/**
 * Free wallet linking: the networks' own transaction messages (MTN MoMo, Telecel Cash, AT Money)
 * say what happened and the new balance. Read on the person's phone with their consent, or pasted
 * by them, these give a real balance and history without a payment partner.
 *
 * Only what a message labels itself is taken (the amount, "balance", "Transaction ID", "fee",
 * "Reference"); a message that doesn't clearly say money came in or went out is ignored. Never a
 * PIN or a code: anything that looks like one is refused. The text itself is never stored.
 */
export type MomoNetwork = "mtn" | "telecel" | "at";
export type MomoMessage = {
  network: MomoNetwork | null;
  direction: "in" | "out";
  kind: "received" | "sent" | "payment" | "cash_out" | "cash_in" | "airtime" | "bill" | "other";
  amountMinor: number;
  feeMinor: number | null;
  balanceMinor: number | null;
  counterparty: string | null;
  txnId: string | null;
  reference: string | null;
};

const MONEY = String.raw`(?:GH[S₵¢C]|₵|¢)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)`;
const minor = (s: string | undefined): number | null => {
  if (!s) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.round(n * 100) : null;
};

/**
 * A safety line the networks add to ordinary transaction messages ("Never share your PIN or OTP
 * with anyone", "MTN will never ask for your PIN"): no code in it. Cut off before anything else
 * is checked; the same rule as the Android app (MomoSms.withoutWarnings).
 */
const WARNING = /[^.!\n]*\b(?:never|not|don'?t|dont|n't)\b[^.!\n]{0,40}\b(?:share|give|disclose|tell|reveal|send|ask|request)\b[^.!\n]*\b(?:pin|otp|code|password|passcode)\b[^.!\n]*[.!]?/gi;
// A sentence with 4 or more digits in a row may hold a code: it is never cut off.
export const withoutWarnings = (text: string) => text.replace(WARNING, (m) => (/\d{4,}/.test(m) ? m : " ")).replace(/\s+/g, " ").trim();

/** A message about a PIN, a one-time code or a verification (once safety lines are cut off): never read. */
export const isSecretMessage = (text: string) => {
  const t = withoutWarnings(text);
  return /\b(?:PIN|OTP|one[-\s]?time|verification\s+code|passcode|password|code\s+is)\b/i.test(t) || /\bcode\b[^.\d]{0,15}\d{4,8}\b|\b\d{4,8}\b[^.\d]{0,15}\bcode\b/i.test(t);
};

export function networkOf(sender: string | null | undefined, text: string): MomoNetwork | null {
  const s = `${sender ?? ""} ${text}`;
  if (/\bMTN\b|MobileMoney|Mobile\s+Money|\bMoMo\b/i.test(s)) return /telecel|vodafone/i.test(s) ? "telecel" : "mtn";
  if (/telecel|vodafone|T-?Cash/i.test(s)) return "telecel";
  if (/\bAT\s*Money\b|AirtelTigo|\bATMoney\b|tigo/i.test(s)) return "at";
  return null;
}

export function parseMomoSms(text: string, sender?: string | null): MomoMessage | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 20 || t.length > 2000 || isSecretMessage(t)) return null;
  const money = [...t.matchAll(new RegExp(MONEY, "gi"))];
  if (money.length === 0) return null;
  const balance = minor(new RegExp(String.raw`(?:current|new|available|your)?\s*bal(?:ance)?\.?\s*(?:is|:|-)?\s*` + MONEY, "i").exec(t)?.[1]);
  const fee = minor(new RegExp(String.raw`\b(?:fee|charge|charges|e-?levy|tax)\b[^\d₵]{0,20}` + MONEY, "i").exec(t)?.[1]);
  // The amount: the first cedi figure that isn't the balance, fee or tax.
  const labelled = new Set([balance, fee].filter((x): x is number => x !== null));
  const amountMinor = money.map((m) => minor(m[1])).find((x): x is number => x !== null && x > 0 && !labelled.has(x)) ?? null;
  if (amountMinor === null) return null;

  const incoming = /\b(?:received|credited|you\s+have\s+received|cash\s*in|deposit(?:ed)?|has\s+been\s+credited)\b/i.test(t);
  const outgoing = /\b(?:sent|paid|payment\s+(?:made|for|to)|debited|transfer(?:red)?\s+to|you\s+have\s+(?:sent|paid|transferred)|withdrawal|withdrawn|cash\s*out|purchase[sd]?|bought)\b/i.test(t);
  if (incoming === outgoing) return null; // unclear: never guessed
  const direction = incoming ? "in" : "out";
  const kind: MomoMessage["kind"] = incoming
    ? /cash\s*in|deposit/i.test(t) ? "cash_in" : "received"
    : /cash\s*out|withdraw/i.test(t) ? "cash_out" : /airtime|bundle|data/i.test(t) ? "airtime" : /bill|ECG|water|DStv|GOtv|prepaid/i.test(t) ? "bill" : /payment|paid|merchant|momopay/i.test(t) ? "payment" : "sent";

  const txnId = /\b(?:financial\s+transaction\s+id|transaction\s+id|trans(?:action)?\.?\s*id|txn\s*id|TID)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9.\-]{4,30})/i.exec(t)?.[1]?.replace(/\.$/, "") ?? null;
  const reference = /\breference\s*[:\-]\s*([^.;\n]{1,40}?)(?=\s*(?:[.;]|transaction|current|new|available|fee|$))/i.exec(t)?.[1]?.trim() || null;
  const who = new RegExp(String.raw`\b(?:from|to)\s+(.{2,60}?)(?=\s*(?:[.,;]|\bon\b|\bat\b|\bcurrent\b|\bnew\b|\bavailable\b|\bref|\btransaction\b|\bfee\b|\bwith\b|\bfor\b|$))`, "i").exec(t.replace(new RegExp(MONEY, "gi"), " "));
  const counterparty = who?.[1]?.trim().replace(/\s+/g, " ") || null;

  return { network: networkOf(sender, t), direction, kind, amountMinor, feeMinor: fee, balanceMinor: balance, counterparty: counterparty && counterparty.length <= 60 ? counterparty : null, txnId, reference };
}

/** Does this look like a MoMo transaction message someone pasted (not a request)? */
export const looksLikeMomoSms = (text: string) => parseMomoSms(text) !== null && /\bbal(?:ance)?\b|transaction\s+id|\bTID\b|financial\s+transaction/i.test(text);
