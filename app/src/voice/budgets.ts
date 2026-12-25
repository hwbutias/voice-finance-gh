/**
 * Monthly budgets per spending category, from the chat (src/server/insights.ts):
 * "set a 300 budget for food", "budget 200 for transport", "limit food to 300 a month",
 * "my budgets", "how is my budget", "remove my food budget".
 * A budget only warns; it never stops a payment. Spending counts the same records as the
 * spending summary (payments made here, and linked MoMo messages).
 */
import { ApiClient } from "../api/client.js";
import { amountOf } from "./debts";

export type Budget = { category: string; max_minor: number; spent_minor: number };

export interface BudgetsBackend {
  list(): Promise<Budget[] | null>;
  set(category: string, maxMinor: number): Promise<Budget | null>;
  remove(category: string): Promise<boolean>;
}

export class ApiBudgets implements BudgetsBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  async list() {
    try {
      const r = await this.client.call<{ budgets: Budget[] }>("GET", "/insights/budgets");
      return r.ok ? r.body.budgets : null;
    } catch {
      return null;
    }
  }
  async set(category: string, maxMinor: number) {
    try {
      const r = await this.client.call<{ budget: Budget }>("PUT", `/insights/budgets/${encodeURIComponent(category)}`, { max_minor: maxMinor });
      return r.ok ? r.body.budget : null;
    } catch {
      return null;
    }
  }
  async remove(category: string) {
    try {
      return (await this.client.call("DELETE", `/insights/budgets/${encodeURIComponent(category)}`)).ok;
    } catch {
      return false;
    }
  }
}

/** Spending categories by the words people use (English, Pidgin, Twi). Order matters: first match wins. */
const WORDS: Array<[string, RegExp]> = [
  ["food", /\b(?:food|chop|eating|groceries|grocery|market|provisions|aduane|nnuane)\b/i],
  ["transport", /\b(?:transport|trotro|taxi|uber|bolt|yango|fuel|petrol|fare|lorry)\b/i],
  ["housing", /\b(?:rent|housing|landlord)\b/i],
  ["education", /\b(?:school(?:\s+fees)?|education|fees|tuition|sukuu)\b/i],
  ["utilities", /\b(?:utilit(?:y|ies)|bills?|light|ecg|electricity|water|dstv|gotv|tv)\b/i],
  ["airtime_data", /\b(?:airtime|data|credit|bundle)\b/i],
  ["health", /\b(?:health|hospital|medicine|drugs|pharmacy|clinic)\b/i],
  ["giving", /\b(?:giving|church|tithe|offering|gifts?|funerals?|donations?)\b/i],
  ["shopping", /\b(?:shopping|clothes|shoes)\b/i],
  ["business", /\b(?:business|stock|goods)\b/i],
  ["people", /\b(?:family|people|sending\s+money)\b/i],
  ["cash", /\b(?:cash(?:\s+out)?)\b/i],
];

export function categoryIn(words: string): string | null {
  for (const [category, re] of WORDS) if (re.test(words)) return category;
  return null;
}

export type BudgetAsk = { set: { category: string; maxMinor: number } } | { remove: string } | { list: true };

export function budgetIn(words: string): BudgetAsk | null {
  const w = words.trim().replace(/[?.!]+$/, "");
  if (/^(?:show\s+|what\s+are\s+|check\s+)?(?:my\s+)?(?:monthly\s+)?budgets?$|^how(?:'s|\s+is|\s+are)\s+(?:my\s+)?budgets?(?:\s+doing)?$|^am\s+i\s+(?:on|within|over)\s+(?:my\s+)?budgets?$/i.test(w)) return { list: true };
  if (/\bbudget\b/i.test(w) && /\b(?:remove|delete|stop|cancel|clear|forget)\b/i.test(w)) {
    const category = categoryIn(w.replace(/\bbudget\b/gi, " "));
    return category ? { remove: category } : null;
  }
  // "set a 300 budget for food", "budget 200 for transport", "my food budget is 300", "limit food to 300 a month".
  const budget = /\bbudget\b/i.test(w);
  const limitCategory = /\b(?:limit|cap|keep)\s+(?:my\s+)?([a-z ]{3,25}?)\s+(?:spending\s+)?(?:to|at|under|below)\b/i.exec(w);
  if (!budget && !limitCategory) return null;
  const category = categoryIn(limitCategory ? limitCategory[1]! : w.replace(/\bbudget\b/gi, " "));
  if (!category) return null;
  if (!budget && !/\b(?:a|per|every|each)\s+month\b|\bmonthly\b/i.test(w)) return null; // "limit food to 300" without "a month" stays with the daily/weekly limits
  const amount = amountOf(/(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:[.,]\d{1,2})?)\s*(?:cedis?|ghs|ghc)?/i.exec(w)?.[1]);
  if (amount === null) return null;
  return { set: { category, maxMinor: amount } };
}
