/**
 * Business mode voice and typed commands (BIZ-001 "voice-based financial
 * summaries"). Fixed keyword rules, no AI and no network, like the agent
 * commands: free, offline and predictable.
 *
 *   "How much did I sell this week?"                 sales
 *   "How much did I spend on transport this month?"  expenses (transport)
 *   "What's my profit today?"                        net (answered as money in minus out, not profit)
 *   "Who owes me?" / "Which invoices are overdue?"   owed / overdue
 *   "Record an expense of 20 cedis for transport"    record: only fills in the form
 *   "Show my report for last month"                  report
 *
 * Questions never change anything. A "record" command only opens the form
 * filled in; the owner checks it and saves.
 *
 * Twi keywords are an unreviewed draft (PRD §11): native speakers must check them.
 */

import type { EntryCategory, EntryKind, PaymentMethod } from "./business.js";
import type { ReportPeriod } from "./business-reports.js";
import { parseCedis, type Pesewas } from "./money.js";

export type BusinessCommand =
  | { kind: "sales"; period: ReportPeriod }
  | { kind: "expenses"; period: ReportPeriod; category: EntryCategory | null }
  | { kind: "net"; period: ReportPeriod }
  | { kind: "owed" }
  | { kind: "overdue" }
  | { kind: "record"; entryKind: EntryKind; amount: Pesewas | null; category: EntryCategory | null; method: PaymentMethod | null }
  | { kind: "report"; period: ReportPeriod }
  | { kind: "unknown" };

const has = (text: string, pattern: RegExp) => pattern.test(text);

function periodIn(text: string): ReportPeriod {
  if (has(text, /\blast month\b|bosome a (ɛ|e)twaa?m|bosome a atwam/)) return "last_month";
  if (has(text, /\b(this month|month)\b|bosome/)) return "month";
  if (has(text, /\b(this week|week)\b|nnaw(ɔ|o)twe/)) return "week";
  return "today";
}

const EXPENSE_CATEGORIES: ReadonlyArray<[RegExp, EntryCategory]> = [
  [/\b(transport|trotro|taxi|uber|bolt|okada|fuel|petrol)\b|kar\b|akwantu/, "transport"],
  [/\brent\b|dan ka/, "rent"],
  [/\b(stock|restock|goods to sell|supplies|supplier)\b/, "stock"],
  [/\b(light|electricity|ecg|prepaid|water|utilities|utility)\b|kanea|nsu\b/, "utilities"],
  [/\b(wages?|salary|salaries|helper|worker|staff)\b|apaade/, "wages"],
  [/\b(airtime|data|bundle)\b/, "airtime_data"],
  [/\b(fees?|charges?|levy|e-?levy)\b/, "fees"],
];
const categoryIn = (text: string) => EXPENSE_CATEGORIES.find(([p]) => p.test(text))?.[1] ?? null;

function methodIn(text: string): PaymentMethod | null {
  if (has(text, /\b(momo|mobile money|mtn|telecel|airtel ?tigo|at money)\b/)) return "momo";
  if (has(text, /\b(bank|transfer)\b/)) return "bank";
  if (has(text, /\bcash\b|sika ankasa/)) return "cash";
  return null;
}

/** The amount said: the number next to a currency word if there is one, else the last number. */
function amountIn(text: string): Pesewas | null {
  const withCurrency = /(?:gh₵|ghs|ghc|₵)\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*(?:cedis?|ghs|ghc|gh₵)/.exec(text);
  const raw = withCurrency ? (withCurrency[1] ?? withCurrency[2]) : [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].at(-1)?.[0];
  if (!raw) return null;
  const parsed = parseCedis(raw);
  return parsed.ok && parsed.pesewas > 0 ? parsed.pesewas : null;
}

const QUESTION = /\b(how much|what|what's|whats|how many|show|tell me|did i|have i)\b|\?|sɛn\b|ɛhe\b/;
const SALE_WORDS = /\b(sell|sold|sales|sale|made|make|income|came in|earned|takings)\b|t(ɔ|o)n\b/;
const SPEND_WORDS = /\b(spend|spent|expenses?|paid for|bought|buy|cost|costs|pay for)\b|s(ɛ|e)e\b/;

export function parseBusinessCommand(input: string): BusinessCommand {
  const text = input.toLowerCase().replace(/\s+/g, " ").trim();
  if (!text) return { kind: "unknown" };

  if (has(text, /\b(report|statement|summary)\b|amanneɛbɔ/)) return { kind: "report", period: periodIn(text) };
  if (has(text, /\b(overdue|late)\b|bere atwam/)) return { kind: "overdue" };
  if (has(text, /\b(owes?|owing|owed|outstanding|debts?|credit customers)\b|de me ka|ka a (ɛ|e)ka/)) return { kind: "owed" };

  const question = QUESTION.test(text);
  if (!question && has(text, /\b(record|add|log|note|enter)\b|kyerɛw|^(i )?(sold|spent|paid|bought)\b/)) {
    const entryKind: EntryKind = SALE_WORDS.test(text) && !SPEND_WORDS.test(text) && !has(text, /\bexpense\b/) ? "sale" : "expense";
    return {
      kind: "record",
      entryKind,
      amount: amountIn(text),
      category: entryKind === "expense" ? categoryIn(text) : null,
      method: methodIn(text),
    };
  }

  const period = periodIn(text);
  if (has(text, /\b(profit|net|left over|in minus out|made overall|gain)\b|mfaso/)) return { kind: "net", period };
  if (SPEND_WORDS.test(text)) return { kind: "expenses", period, category: categoryIn(text) };
  if (SALE_WORDS.test(text)) return { kind: "sales", period };
  return { kind: "unknown" };
}
