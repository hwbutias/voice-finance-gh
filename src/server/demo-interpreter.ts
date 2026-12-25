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
 *   "Keep only 1000 cedis in my MTN and move the rest to GCB"
 *   "When my MTN goes above GH₵1,000, send the extra to GCB, up to 2000 a day"
 *
 * Several requests in one message are split at "and", "then", commas and
 * semicolons when the next part starts with its own action ("Send Ama 100
 * cedis, buy me 20 cedis airtime and pay my internet bill" is three).
 *
 *   "How much did I send to my mother last month?"  (answered on the Insights screen)
 *
 *   "Cancel that"                "I sent money to the wrong number"
 *
 * Amounts are digits, or Twi number words next to "cedis" ("cedis ɔha" = 100; unreviewed).
 * Anything else becomes help_request.
 * Its answer goes through exactly the same checks as a real AI's, so
 * replacing it with one changes nothing else.
 */

import { bankNamed } from "../banks.js";
import type { AccountHint, InterpretInput, InterpretOutcome, Interpreter } from "./assistant.js";

const PHONE = /(?:\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/;
const TWI = /[ɛɔ]|\b(mɛpɛ|mepɛ|sɛ|kɔma|koma|sika|me|wo|ɛhe|soma|sendi|fa|mede|wode|meyi|aka|sidi|medaase|ɛte)\b/i;
// "cedis" is said in Twi too, so it isn't a sign of English.
const ENGLISH = /\b(send|transfer|pay|balance|how|much|my|to|from|what)\b/i;
const BALANCE = /\b(balance|balances)\b|how much (?:money )?(?:do i have|is in|is left|have i got)|\bsika\s+(?:sɛn|ahe)\b|\bsika\s+(?:aka|a\s+ɛ?aka|a\s+ɛwɔ\s+(?:me|wo)\s+\w+\s+mu)\b.*\b(?:sɛn|ahe)\b|\baka\s+(?:sɛn|ahe)\b|\bsika\s+dodoɔ\b/i;
/** A question about past money (INS-001), not a request to move any. */
const MONEY_QUESTION =
  /^(?:please\s+)?(?:how much (?:did|have|money) i?\s*(?:i\s+)?(?:send|sent|spend|spent|pay|paid|give|gave|receive|received|get|got|earn|earned|transfer|transferred)|how much (?:money )?(?:came|come) in|how much (?:did|have) i (?:pay|paid) in fees|how am i doing|anything unusual|is there anything unusual|what are my (?:regular|recurring|monthly) payments|where did my money go|where does my money go|what (?:did|do) i spend (?:the )?most (?:money )?on|what (?:have|did) i spent? (?:the )?most on|(?:show|give) me my (?:transactions|payments|spending) (?:this|last) (?:week|month)|my biggest (?:spending|expenses?)|(?:give me|show me|read me) (?:a |my )?(?:summary|insights|spending)|download my statement)|sika s(?:ɛ|e)n na me(?:de|fa)\s+maa/i;
const TRANSFER = /\b(send|sendi|transfer|pay|give|dash|momo|soma|kɔma|koma)\b/i;
// Twi "fa … ma Ama" (take … give Ama), "mede … rekɔ ama Ama" (I'm taking … to Ama): a send when an amount is said.
const TWI_GIVE = /^(?:(?:me\s?)?pɛ\s+sɛ\s+)?(?:fa|mede|wode|me\s+de|de)\b.*\b(?:ma|ama|rekɔ\s+ama|kɔ\s*ma)\s+(?!me\b)[A-Za-zɛɔƐƆ][\w'ɛɔƐƆ-]*/i;
const AIRTIME = /\b(airtime|credit|top[\s-]?up|recharge)\b/i;
const DATA = /\b(data|bundles?)\b/i;
const CASH_OUT = /\b(withdraw|cash[\s-]?out|(?:me|wo)?yi\s+sika)\b/i;
const CASH_IN = /\b(deposit|cash[\s-]?in)\b/i;
const PAY_WORD = /\b(pay|tua)\b/i;
const BILL = /\b(bill|bills|ecg|light|electricity|prepaid|postpaid|water|dstv|tv|internet|wifi|surfline)\b/i;
/** What starts a new request inside one message. */
const ACTION = /^(?:please\s+)?(?:also\s+)?(send|sendi|transfer|pay|give|dash|momo|buy|get|top[\s-]?up|recharge|check|what|how|soma|tɔ|tua|withdraw|deposit|cash)\b/i;
/** Long digit runs that are not phone numbers: meter, customer or smartcard numbers. */
const REFERENCE = /\b\d(?:[\s-]?\d){5,15}\b/;
/** "meter 0123 4567 890", "account number 0412334455", "smartcard 4123456789": the bill's own number. */
const LABELLED_REFERENCE = /\b(?:meter|account|acct|smart\s?card|customer|iuc|contract)(?:\s+(?:no\.?|number|#))?\s*[:#]?\s*(\d(?:[\s-]?\d){5,15})\b/i;
const NOT_NAMES = new Set(["money", "cedi", "cedis", "ghs", "me", "my", "the", "some", "it", "him", "her", "them", "sika", "from", "to",
  // Verbs and fillers after "to" ("I want to transfer money") or after "send" ("send someone"), never a person.
  "send", "sendi", "transfer", "pay", "give", "dash", "momo", "buy", "get", "help", "make", "do", "check", "you", "your", "us", "someone", "somebody", "anyone", "a", "an"]);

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

/**
 * Twi number words (unreviewed drafts; decision 4). Only read next to "cedis"/"sidi", so an
 * everyday word is never taken for an amount. "aduonu ne enum" = 25.
 */
const TWI_NUMBERS: Record<string, number> = {
  baako: 1, biako: 1, mmienu: 2, abien: 2, mmiɛnsa: 3, abiɛsa: 3, ɛnan: 4, anan: 4, enum: 5, anum: 5, nsia: 6, asia: 6, nson: 7, ason: 7,
  nwɔtwe: 8, awɔtwe: 8, nkron: 9, akron: 9, du: 10, aduonu: 20, aduasa: 30, aduanan: 40, aduonum: 50, aduosia: 60, aduoson: 70,
  aduowɔtwe: 80, aduokron: 90, ɔha: 100, oha: 100, ahanu: 200, ahaasa: 300, ahanan: 400, ahanum: 500, ahansia: 600, ahanson: 700,
  ahanwɔtwe: 800, ahankron: 900, apem: 1000,
};
const TWI_NUMBER = `(?:${Object.keys(TWI_NUMBERS).sort((a, b) => b.length - a.length).join("|")})`;
const TWI_AMOUNT = new RegExp(
  `(?:cedis?|sidi)\\s+(${TWI_NUMBER}(?:\\s+ne\\s+${TWI_NUMBER})*)(?![a-zɛɔ])|(?<![a-zɛɔ])(${TWI_NUMBER}(?:\\s+ne\\s+${TWI_NUMBER})*)\\s+(?:cedis?|sidi)`,
  "i",
);

function twiAmount(text: string): string | null {
  const m = TWI_AMOUNT.exec(text);
  const words = (m?.[1] ?? m?.[2])?.toLowerCase().split(/\s+ne\s+/);
  if (!words) return null;
  return String(words.reduce((sum, w) => sum + (TWI_NUMBERS[w] ?? 0), 0));
}

function amount(text: string): string | null {
  const withoutPhone = text.replace(PHONE, " ");
  const match = /(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:[.,]\d{1,2})?)\s*(?:cedis?|ghs)?/i.exec(withoutPhone);
  return match?.[1]?.replace(",", ".") ?? twiAmount(withoutPhone);
}

/** Bank names a person might say ("GCB", "Ecobank", "Stanbic Bank"). */
// The five with a bank code in the intent schema, then other banks with a USSD menu (the app
// matches those by name, app/src/voice/banks.ts); their bank_code stays null.
const BANK_WORD = /\b(gcb|ecobank|eco\s*bank|calbank|cal\s+bank|fidelity|stanbic|absa|access|zenith|uba|gt\s?bank|gtb|republic|prudential|first\s+atlantic|first\s?bank|bank\s+of\s+africa|adb|nib|cbg|consolidated|omni\s?bsic|ghana\s?pay)\b/i;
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
    if (/\b(buy|get|for|ma)\s+me\b|\bmy (?:phone|number|line)\b/i.test(text)) return { type: "self" };
    const forName = /\bfor\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1];
    return forName && !NOT_NAMES.has(forName.toLowerCase()) ? { type: "contact_name", name: forName } : null;
  }
  // "the person I paid yesterday", "my last recipient": the app finds them in its recent list.
  const recent = /\b(?:the\s+)?(?:person|people|someone|one)\s+(?:that\s+|who\s+)?i\s+(?:paid|sent)(?:\s+(?:yesterday|last))?|\b(?:my\s+)?(?:last|latest|previous)\s+(?:person|recipient|payee)\b/i.exec(text)?.[0];
  if (recent) return { type: "contact_name", name: recent.trim() };
  // "to my landlord": a nickname.
  const mine = /\bto\s+my\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1] ?? /\b(?:send|sendi|give|pay|dash|momo)\s+my\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1];
  if (mine && !NOT_NAMES.has(mine.toLowerCase())) return { type: "contact_name", name: mine };
  const candidates = [
    /\bto\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
    /\b(?:send|sendi|pay|give|dash|momo|soma|kɔma|koma)\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
    // Twi: "… ma Ama", "… rekɔ ama Ama", "… kɔ ma Kofi".
    /\b(?:rekɔ\s+ama|kɔ\s*ma|ama|ma)\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
  ];
  const name = candidates.find((n) => n !== undefined && !NOT_NAMES.has(n.toLowerCase()));
  return name ? { type: "contact_name", name } : null;
}

// ---------------------------------------------------------------------------
// Automation rules (PRD §18): drafted only; the user reviews and switches them on.
// ---------------------------------------------------------------------------

const RULE =
  /\b(?:when(?:ever)?|every\s*time|once|if)\b.*\b(?:above|over|more\s+than|exceeds?|reaches?|passes?|hits?)\b|\bkeep\s+(?:only\s+|at\s+most\s+|just\s+|a\s+maximum\s+of\s+)?(?:gh₵|ghs|₵)?\s*\d|\b(?:the\s+)?(?:rest|extra|excess)\b.*\b(?:to|into)\b|\b(?:create|set\s*up|make|add)\s+(?:a|an|new)?\s*(?:automation|automatic|rule)/i;
const RULE_AMOUNT = "(?:gh₵|ghs|₵)?\\s*(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)";
const DAILY = [
  new RegExp(`${RULE_AMOUNT}\\s*(?:cedis?|ghs)?\\s*(?:a|per|each|every)\\s+day\\b`, "i"),
  new RegExp(`\\bdaily\\s+(?:limit|max(?:imum)?)\\s+(?:of\\s+)?${RULE_AMOUNT}`, "i"),
  new RegExp(`${RULE_AMOUNT}\\s*(?:cedis?|ghs)?\\s+daily\\b`, "i"),
];

/** Is this message describing a standing rule rather than a one-off payment? */
export function looksLikeRule(text: string): boolean {
  return RULE.test(text);
}

/** Every account the text names, by its first word ("MTN", "GCB") or "MoMo", in the order said. */
function accountsNamed(text: string, accounts: readonly AccountHint[]): Array<{ id: string; at: number }> {
  const found: Array<{ id: string; at: number }> = [];
  for (const account of accounts) {
    const words = [account.name.split(/\s+/)[0]!, ...(/momo/i.test(account.name) ? ["momo"] : [])];
    for (const word of words) {
      // Two-letter names ("AT") count only in capitals: "at" is an everyday word.
      const re = new RegExp(`\\b${word.replace(/[^a-z0-9]/gi, "")}\\b`, word.length <= 2 ? "g" : "gi");
      for (const m of text.matchAll(re)) found.push({ id: account.id, at: m.index });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

function ruleCedis(raw: string | undefined): string | null {
  return raw ? raw.replace(/,/g, "") : null;
}

/** "Keep only 1000 in my MTN, move the rest to GCB": the parts of the rule that were said. */
function ruleDraft(text: string, accounts: readonly AccountHint[]): Record<string, string | null> {
  let rest = text;
  let daily: string | null = null;
  for (const re of DAILY) {
    const m = re.exec(rest);
    if (m) {
      daily = ruleCedis(m[1]);
      rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
      break;
    }
  }
  const named = accountsNamed(rest, accounts);
  // The destination follows "to"/"into"; the source is the first other account named.
  const destination =
    named.find((n) => /\b(?:to|into)\s+(?:my\s+|the\s+)?$/i.test(rest.slice(Math.max(0, n.at - 12), n.at)))?.id ?? null;
  const source = named.find((n) => n.id !== destination)?.id ?? null;
  const keep = ruleCedis(new RegExp(RULE_AMOUNT, "i").exec(rest.replace(PHONE, " "))?.[1]);
  return { source_account_id: source, destination_account_id: destination, keep_cedis: keep, daily_limit_cedis: daily };
}

// Rules that already exist (PRD §18 "pause, resume, modify"): the app finds the rule and the
// user taps to confirm; nothing changes from the words alone. Twi words are unreviewed drafts.
const RULE_WORD = /\b(?:rules?|automations?|automatic\s+(?:transfers?|sweeps?|moves?|rules?)|auto[\s-]?sweeps?|sweeps?)\b|\bmmara\b/i;
const STOP_ALL = /\b(?:stop|pause|turn\s+off|switch\s+off|disable|halt|freeze)\b.*\b(?:all|every|everything)\b|\bemergency\s+(?:stop|pause)\b|\bgyae\b.*\bnyinaa\b/i;
const RESUME = /\b(?:resume|restart|unpause|re-?enable|start\s+(?:\w+\s+){0,3}again|turn\s+(?:\w+\s+){0,3}(?:back\s+)?on|switch\s+(?:\w+\s+){0,3}(?:back\s+)?on)\b|\bsan\s+sɔ(?![a-zɛɔ])/i;
const PAUSE = /\b(?:pause|stop|turn\s+off|switch\s+off|disable|suspend|hold)\b|\bgyae\b/i;
const MODIFY = /\b(?:change|edit|modify|update|adjust|raise|lower|increase|reduce)\b|\bsesa\b/i;

/** "Pause my MTN rule", "turn my rule back on", "stop all automatic transfers", "change my rule to keep 500". */
function ruleControl(text: string, accounts: readonly AccountHint[]): Record<string, unknown> | null {
  if (!RULE_WORD.test(text) && !/\bemergency\s+(?:stop|pause)\b/i.test(text)) return null;
  if (MODIFY.test(text)) return { intent: "modify_automation", rule: ruleDraft(text, accounts) };
  const source = accountsNamed(text, accounts)[0]?.id ?? null;
  if (STOP_ALL.test(text)) return { intent: "pause_automation", rule_action: "stop_all", source_account_id: null };
  if (RESUME.test(text)) return { intent: "pause_automation", rule_action: "resume", source_account_id: source };
  if (PAUSE.test(text)) return { intent: "pause_automation", rule_action: "pause", source_account_id: source };
  return null;
}

/** One message → its separate requests (see the header). */
export function splitRequests(text: string): string[] {
  // A rule is one request even when it says "and send the rest".
  if (looksLikeRule(text) || RULE_WORD.test(text)) return [text];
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

/** ROUTE-001: "using whichever account charges the lowest fee", "from the cheapest account". */
const CHEAPEST = /\b(cheapest|lowest fee|least fee|smallest fee|lowest charges?|whichever (?:account )?is cheaper|cheaper account)\b|ka a ɛsua (?:koraa|sen biara)/i;

/**
 * FRAUD-001: "I've been scammed", "report a scam", "someone is using my account",
 * "freeze my account" → the Safety screen (report, pause sending). Twi: "wɔadaadaa me".
 */
/** "Cancel that", "never mind", "gyae": stop what is being prepared. Only a short message on its own. */
const CANCEL = /^(?:please\s+)?(?:cancel|stop|never\s?mind|forget(?:\s+it)?|don'?t\s+send(?:\s+it)?|gyae)(?:\s+(?:it|that|this|the\s+payment|no|ɛno))?(?:\s+please)?[.!]?$/i;
/** A payment to the wrong person, or money to get back (not a scam: FRAUD covers those). */
const DISPUTE =
  /\b(?:wrong\s+(?:number|person|account|recipient|name)|by\s+mistake|mistakenly|(?:want|get|need)\s+(?:it|my\s+money|the\s+money)\s+back|reverse\s+(?:the\s+|a\s+|my\s+)?(?:payment|transaction|transfer)|dispute|refund)\b|mfomso(?:ɔ|o)|san\s+de\s+(?:kɔma|bra)/i;

const FRAUD = /\b(?:i(?:'ve| have)? (?:been|got|was) (?:scammed|defrauded|hacked|duped|tricked)|(?:report|reporting) (?:a |the )?(?:scam(?:mer)?|fraud)|(?:scammer|fraudster)s?\b.*\b(?:took|stole|has)|someone (?:else )?(?:is using|used|hacked|stole|took) (?:my|money from my)|(?:freeze|block|lock|pause) (?:my )?(?:account|wallet|momo|sending)|my phone (?:was|is|got) (?:stolen|lost))\b|w(?:ɔ|o)adaadaa me|nnaadaa(?:fo(?:ɔ|o))? bi/i;

/** All the requests in one message, in order. */
export function interpretAllWithRules(input: InterpretInput): { requests: unknown[] } {
  return { requests: splitRequests(input.text).map((text) => interpretWithRules({ ...input, text })) };
}

/** One request. */
export function interpretWithRules(input: InterpretInput): unknown {
  const text = input.text;
  const base = { language: language(text), amount_cedis: null, source_account_id: null, source_preference: CHEAPEST.test(text) ? "cheapest" : null, recipient: null, reference: null };
  const control = ruleControl(text, input.accounts);
  if (control) return { ...base, ...control };
  if (looksLikeRule(text)) return { ...base, intent: "create_automation", rule: ruleDraft(text, input.accounts) };
  if (CANCEL.test(text.trim())) return { ...base, intent: "cancel_action" };
  if (FRAUD.test(text)) return { ...base, intent: "fraud_report" };
  // "Send back the 200 Kofi sent me by mistake" is a payment to make, not a complaint.
  if (DISPUTE.test(text) && !/^(?:please\s+)?(?:send|sendi|transfer|soma|pay|return)\b/i.test(text.trim())) return { ...base, intent: "transaction_dispute" };
  if (MONEY_QUESTION.test(text.trim())) return { ...base, intent: "financial_summary" };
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
    // "1GB", "500 MB": a bundle size, never cedis (the bundle is chosen on the network's own list).
    const cedisOnly = text.replace(/\d+(?:\.\d+)?\s*(?:gb|gig|gigs|gigabytes?|mb|megabytes?)\b/gi, " ");
    return { ...base, intent: AIRTIME.test(text) ? "airtime_purchase" : "data_purchase", amount_cedis: amount(cedisOnly), source_account_id: source, recipient: recipient(text) };
  }
  if (PAY_WORD.test(text) && BILL.test(text)) {
    // A number named as a meter, account or smartcard number is that, even when it looks like a phone number.
    const labelled = LABELLED_REFERENCE.exec(text);
    const withoutPhone = labelled ? text.replace(labelled[0], " ") : text.replace(PHONE, " ");
    const reference = labelled ? labelled[1]!.replace(/[\s-]/g, "") : (REFERENCE.exec(withoutPhone)?.[0]?.replace(/[\s-]/g, "") ?? null);
    const rest = labelled ? withoutPhone : reference ? withoutPhone.replace(REFERENCE, " ") : withoutPhone;
    return {
      ...base,
      intent: "bill_payment",
      amount_cedis: amount(rest),
      source_account_id: source,
      recipient: { type: "biller", biller_name: billerName(text), customer_reference: reference },
    };
  }
  if (TRANSFER.test(text) || (TWI_GIVE.test(text) && amount(text) !== null)) {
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
      reference: paymentReference(text),
    };
  }
  return { ...base, intent: "help_request" };
}

/**
 * The user's reference for a transfer, from the end of the request: "… reference transport",
 * "… for school fees", "… ref: rent". Plain words only (never digits, so never a PIN or code).
 */
export function paymentReference(text: string): string | null {
  const t = text.trim().replace(/[.!?]+$/, "");
  const m = /\b(?:reference|ref|note|message|for)\s*[:\-]?\s*["“']?([\p{L}][\p{L} '&-]{0,38}[\p{L}])["”']?$/iu.exec(t);
  if (!m) return null;
  const words = m[1]!.trim();
  // "for me", "for him", "for you": who it's for, not what for.
  if (/^(?:me|you|him|her|them|us|myself|mum|mom|dad)$/i.test(words)) return null;
  // Amounts in words ("for twenty cedis") are not references.
  if (/\b(?:cedis?|sidi|pesewas?)\b/i.test(words)) return null;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function createDemoInterpreter(): Interpreter {
  return {
    kind: "demo_rules",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      return { ok: true, proposal: interpretAllWithRules(input) };
    },
  };
}
