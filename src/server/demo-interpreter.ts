/**
 * Free demo stand-in for the assistant's AI service: simple keyword rules,
 * NO AI and no network. It lets typing work in development without any API
 * key or cost. It understands only a few English (and a little Twi) patterns:
 *
 *   "Send Ama 20 cedis"          "Send 50 to 024 412 3456"
 *   "Transfer 20 from my MTN to Kofi"
 *   "What's my balance?"         "How much is in my GCB?"
 *
 * Amounts must be written as digits. Anything else becomes help_request.
 * Its answer goes through exactly the same checks as a real AI's, so
 * replacing it with one changes nothing else.
 */

import type { AccountHint, InterpretInput, InterpretOutcome, Interpreter } from "./assistant.js";

const PHONE = /(?:\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/;
const TWI = /[ɛɔ]|\b(mɛpɛ|mepɛ|sɛ|kɔma|koma|sika|me|wo|ɛhe|soma|sendi)\b/i;
const ENGLISH = /\b(send|transfer|pay|balance|cedis?|how|much|my|to|from|what)\b/i;
const BALANCE = /\b(balance|balances)\b|how much (?:money )?(?:do i have|is in|is left|have i got)|\bsika\s+(?:sɛn|ahe)\b/i;
const TRANSFER = /\b(send|sendi|transfer|pay|soma|kɔma|koma)\b/i;
const NOT_NAMES = new Set(["money", "cedi", "cedis", "ghs", "me", "my", "the", "some", "it", "him", "her", "them", "sika", "from", "to"]);

function language(text: string): "en" | "tw" | "mixed" {
  const tw = TWI.test(text);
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

function recipient(text: string): Record<string, string> | null {
  const phone = PHONE.exec(text)?.[0];
  if (phone) return { type: "phone_number", phone_number: phone.trim() };
  if (/\b(myself|to me)\b/i.test(text)) return { type: "self" };
  const candidates = [
    /\bto\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
    /\b(?:send|sendi|pay|kɔma|koma)\s+([A-Za-z][A-Za-z'-]+)/i.exec(text)?.[1],
  ];
  const name = candidates.find((n) => n !== undefined && !NOT_NAMES.has(n.toLowerCase()));
  return name ? { type: "contact_name", name } : null;
}

export function interpretWithRules(input: InterpretInput): unknown {
  const text = input.text;
  const base = { language: language(text), amount_cedis: null, source_account_id: null, recipient: null, reference: null };
  if (BALANCE.test(text)) return { ...base, intent: "balance_enquiry", source_account_id: namedAccount(text, input.accounts) };
  if (TRANSFER.test(text)) {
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
      return { ok: true, proposal: interpretWithRules(input) };
    },
  };
}
