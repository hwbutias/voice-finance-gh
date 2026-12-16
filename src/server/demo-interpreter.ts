/**
 * Free demo stand-in for the assistant's AI service: simple keyword rules,
 * NO AI and no network. It lets typing work in development without any API
 * key or cost. It understands only a few English (and a little Twi) patterns:
 *
 *   "Send Ama 20 cedis"          "Send 50 to 024 412 3456"
 *   "Transfer 20 from my MTN to Kofi"
 *   "What's my balance?"         "How much is in my GCB?"
 *   "Buy me 20 cedis airtime"    "Buy 10 cedis data for Kofi"
 *   "Pay my internet bill"       "Pay ECG 50 cedis for meter 0123 4567 890"
 *   "Send 500 to my landlord"    "Send 30 cedis to the person I paid yesterday"
 *   "Send 200 cedis to GCB account 1021300040506"
 *   "Withdraw 100 cedis"         "Deposit 50 cedis into my MTN"
 *
 * Several requests in one message are split at "and", "then", commas and
 * semicolons when the next part starts with its own action ("Send Ama 100
 * cedis, buy me 20 cedis airtime and pay my internet bill" is three).
 *
 * Amounts must be written as digits. Anything else becomes help_request.
 * Its answer goes through exactly the same checks as a real AI's, so
 * replacing it with one changes nothing else.
 */

import { bankNamed } from "../banks.js";
import type { AccountHint, InterpretInput, InterpretOutcome, Interpreter } from "./assistant.js";

const PHONE = /(?:\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/;
const TWI = /[ɛɔ]|\b(mɛpɛ|mepɛ|sɛ|kɔma|koma|sika|me|wo|ɛhe|soma|sendi)\b/i;
const ENGLISH = /\b(send|transfer|pay|balance|cedis?|how|much|my|to|from|what)\b/i;
const BALANCE = /\b(balance|balances)\b|how much (?:money )?(?:do i have|is in|is left|have i got)|\bsika\s+(?:sɛn|ahe)\b/i;
const TRANSFER = /\b(send|sendi|transfer|pay|soma|kɔma|koma)\b/i;
const AIRTIME = /\b(airtime|credit|top[\s-]?up|recharge)\b/i;
const DATA = /\b(data|bundles?)\b/i;
const CASH_OUT = /\b(withdraw|cash[\s-]?out|yi\s+sika)\b/i;
const CASH_IN = /\b(deposit|cash[\s-]?in)\b/i;
const BILL = /\b(bill|bills|ecg|light|electricity|prepaid|postpaid|water|dstv|tv|internet|wifi|surfline)\b/i;
/** What starts a new request inside one message. */
const ACTION = /^(?:please\s+)?(?:also\s+)?(send|sendi|transfer|pay|buy|get|top[\s-]?up|recharge|check|what|how|soma|tɔ|withdraw|deposit|cash)\b/i;
/** Long digit runs that are not phone numbers: meter, customer or smartcard numbers. */
const REFERENCE = /\b\d(?:[\s-]?\d){5,15}\b/;
const NOT_NAMES = new Set(["money", "cedi", "cedis", "ghs", "me", "my", "the", "some", "it", "him", "her", "them", "sika", "from", "to"]);

function language(text: string): "en" | "tw" | "mixed" {
  // English "me" ("buy me airtime", "send it to me") is not Twi "me".
  const tw = TWI.test(text.replace(/\b(buy|get|for|to|pay)\s+me\b/gi, " "));
  if (!tw) return "en";
  return ENGLISH.test(text) ? "mixed" : "tw";
}

/** "from my MTN", "in my GCB": an account the user named, by the first word of its name. */
function namedAccount(text: string, accounts: readonly AccountHint[]): string | null {
  const after = /\b(?:from|in|on)\s+(?:my\s+)?([a-z]+)/i.exec(text)?.[1]?.toLowerCase();
  if (!after) return null;
  const found = accounts.filter((a) => a.name.toLowerCase().split(/\s+/)[0] === after);
  return found.length === 1 ? found[0]!.id : null;
}

function amount(text: string): string | null {
  const withoutPhone = text.replace(PHONE, " ");
  const match = /(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:[.,]\d{1,2})?)\s*(?:cedis?|ghs)?/i.exec(withoutPhone);
  return match?.[1]?.replace(",", ".") ?? null;
}

/** Bank names a person might say ("GCB", "Ecobank", "Stanbic Bank"). */
const BANK_WORD = /\b(gcb|ecobank|eco\s*bank|calbank|cal\s+bank|fidelity|stanbic)\b/i;
const ACCOUNT_NUMBER = /\b\d(?:[\s-]?\d){9,15}\b/;

/**
 * "to GCB account 1021300040506", "to my Ecobank account", "to a bank account":
 * a bank account recipient (REC-07). A bank after "from/in/on" is the user's own
 * account to pay from, not a recipient. Missing parts stay null; the app asks.
 */
function bankAccount(text: string): Record<string, string | null> | null {
  // Read on the raw text: a long account number can contain something phone-shaped.
  const word = BANK_WORD.exec(text);
  const ownAccount = word ? /\b(?:from|in|on)\s+(?:my\s+)?$/i.test(text.slice(0, word.index)) : false;
  const bankWord = word && !ownAccount ? word[1]! : null;
  if (!bankWord && !/\bbank\s+account\b/i.test(text)) return null;
  const number = ACCOUNT_NUMBER.exec(text)?.[0]?.replace(/[\s-]/g, "") ?? null;
  return { type: "bank_account", bank_code: bankWord ? (bankNamed(bankWord.replace(/\s+/g, ""))?.code ?? null) : null, account_number: number };
}

function recipient(text: string): Record<string, string | null> | null {
  const phone = PHONE.exec(text)?.[0];
  if (phone) return { type: "phone_number", phone_number: phone.trim() };
  if (/\b(myself|to me)\b/i.test(text)) return { type: "self" };
  // Airtime or data: "buy me ...", "for me", "for Kofi".
  if (AIRTIME.test(text) || DATA.test(text)) {
    if (/\b(buy|get|for)\s+me\b|\bmy (?:phone|number|line)\b/i.test(text)) return { type: "self" };
    const forName = /\bfor\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1];
    return forName && !NOT_NAMES.has(forName.toLowerCase()) ? { type: "contact_name", name: forName } : null;
  }
  // "the person I paid yesterday", "my last recipient": the app finds them in its recent list.
  const recent = /\b(?:the\s+)?(?:person|people|someone|one)\s+(?:that\s+|who\s+)?i\s+(?:paid|sent)(?:\s+(?:yesterday|last))?|\b(?:my\s+)?(?:last|latest|previous)\s+(?:person|recipient|payee)\b/i.exec(text)?.[0];
  if (recent) return { type: "contact_name", name: recent.trim() };
  // "to my landlord": a nickname.
  const mine = /\bto\s+my\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1];
  if (mine && !NOT_NAMES.has(mine.toLowerCase())) return { type: "contact_name", name: mine };
  const candidates = [
    /\bto\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
    /\b(?:send|sendi|pay|kɔma|koma)\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
  ];
  const name = candidates.find((n) => n !== undefined && !NOT_NAMES.has(n.toLowerCase()));
  return name ? { type: "contact_name", name } : null;
}

/** One message → its separate requests (see the header). */
export function splitRequests(text: string): string[] {
  const parts = text.split(/\s*(?:[,;]|\band then\b|\bthen\b|\band\b)\s*/i).filter((p) => p.trim() !== "");
  const requests: string[] = [];
  for (const part of parts) {
    if (requests.length === 0 || ACTION.test(part.trim())) requests.push(part.trim());
    else requests[requests.length - 1] += ` and ${part.trim()}`;
  }
  return requests.length > 0 ? requests : [text];
}

function billerName(text: string): string {
  const word = BILL.exec(text.replace(/\bbills?\b/gi, " "))?.[1]?.toLowerCase();
  return word ?? "bill";
}

/** All the requests in one message, in order. */
export function interpretAllWithRules(input: InterpretInput): { requests: unknown[] } {
  return { requests: splitRequests(input.text).map((text) => interpretWithRules({ ...input, text })) };
}

/** One request. */
export function interpretWithRules(input: InterpretInput): unknown {
  const text = input.text;
  const base = { language: language(text), amount_cedis: null, source_account_id: null, recipient: null, reference: null };
  if (BALANCE.test(text)) return { ...base, intent: "balance_enquiry", source_account_id: namedAccount(text, input.accounts) };
  const source = namedAccount(text, input.accounts);
  // Cash with an agent: the app asks which agent on its Cash screen.
  if (CASH_OUT.test(text)) return { ...base, intent: "cash_out", amount_cedis: amount(text), source_account_id: source };
  if (CASH_IN.test(text)) {
    const into = /\b(?:into|to)\s+(?:my\s+)?([a-z]+)/i.exec(text)?.[1]?.toLowerCase();
    const wallet = into ? input.accounts.filter((a) => a.name.toLowerCase().split(/\s+/)[0] === into) : [];
    return { ...base, intent: "cash_in", amount_cedis: amount(text), source_account_id: wallet.length === 1 ? wallet[0]!.id : source, recipient: { type: "self" } };
  }
  if (AIRTIME.test(text) || DATA.test(text)) {
    return { ...base, intent: AIRTIME.test(text) ? "airtime_purchase" : "data_purchase", amount_cedis: amount(text), source_account_id: source, recipient: recipient(text) };
  }
  if (/\bpay\b/i.test(text) && BILL.test(text)) {
    const withoutPhone = text.replace(PHONE, " ");
    const reference = REFERENCE.exec(withoutPhone)?.[0]?.replace(/[\s-]/g, "") ?? null;
    const rest = reference ? withoutPhone.replace(REFERENCE, " ") : withoutPhone;
    return {
      ...base,
      intent: "bill_payment",
      amount_cedis: amount(rest),
      source_account_id: source,
      recipient: { type: "biller", biller_name: billerName(text), customer_reference: reference },
    };
  }
  if (TRANSFER.test(text)) {
    const bank = bankAccount(text);
    if (bank) {
      const number = bank.account_number;
      const rest = number ? text.replace(ACCOUNT_NUMBER, " ") : text;
      return { ...base, intent: "money_transfer", amount_cedis: amount(rest), source_account_id: namedAccount(rest, input.accounts), recipient: bank };
    }
    return {
      ...base,
      intent: "money_transfer",
      amount_cedis: amount(text),
      source_account_id: namedAccount(text, input.accounts),
      recipient: recipient(text),
    };
  }
  return { ...base, intent: "help_request" };
}

export function createDemoInterpreter(): Interpreter {
  return {
    kind: "demo_rules",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      return { ok: true, proposal: interpretAllWithRules(input) };
    },
  };
}
