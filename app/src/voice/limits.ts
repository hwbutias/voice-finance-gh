/**
 * Spending limits from the chat (src/server/spend-limits.ts): "Don't let me spend more than 500
 * cedis a day", "Set my weekly limit to 1000", "My limits", "Remove my daily limit". Every payment
 * is checked before it's confirmed.
 */
import { ApiClient } from "../api/client.js";

export type LimitPeriod = "day" | "week" | "month";
export type LimitOver = { period: LimitPeriod; max_minor: number; spent_minor: number };
export type Limit = { period: LimitPeriod; max_minor: number; spent_minor: number };

export interface SpendLimitsBackend {
  check(amountMinor: number): Promise<LimitOver | null>;
  set(period: LimitPeriod, maxMinor: number): Promise<boolean>;
  remove(period: LimitPeriod): Promise<boolean>;
  list(): Promise<Limit[] | null>;
}

export class ApiSpendLimits implements SpendLimitsBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  async check(amountMinor: number) {
    try {
      const r = await this.client.call<{ over: LimitOver | null }>("GET", `/spend-limits/check?amount_minor=${amountMinor}`);
      return r.ok ? r.body.over : null;
    } catch {
      return null;
    }
  }
  async set(period: LimitPeriod, maxMinor: number) {
    try {
      return (await this.client.call("PUT", `/spend-limits/${period}`, { max_minor: maxMinor })).ok;
    } catch {
      return false;
    }
  }
  async remove(period: LimitPeriod) {
    try {
      return (await this.client.call("DELETE", `/spend-limits/${period}`)).ok;
    } catch {
      return false;
    }
  }
  async list() {
    try {
      const r = await this.client.call<{ limits: Limit[] }>("GET", "/spend-limits");
      return r.ok ? r.body.limits : null;
    } catch {
      return null;
    }
  }
}

const PERIOD = (w: string): LimitPeriod | null =>
  /\b(?:a|per|each|every)\s+day\b|\bdaily\b|\bɛda\b/i.test(w) ? "day" : /\b(?:a|per|each|every)\s+week\b|\bweekly\b/i.test(w) ? "week" : /\b(?:a|per|each|every)\s+month\b|\bmonthly\b/i.test(w) ? "month" : null;

/** What some words ask about limits, or null. */
export function limitIn(words: string): { set: { period: LimitPeriod; maxMinor: number } } | { remove: LimitPeriod | "all" } | { list: true } | null {
  const w = words.trim();
  if (/^(?:show\s+|what\s+are\s+)?(?:my\s+)?(?:spending\s+)?limits\??$/i.test(w)) return { list: true };
  if (/\b(?:remove|delete|stop|cancel|turn\s+off|clear)\b.*\blimits?\b/i.test(w)) {
    if (/\ball\b|\blimits\b/i.test(w) && !PERIOD(w)) return { remove: "all" };
    const p = PERIOD(w);
    return p ? { remove: p } : null;
  }
  const isLimit = /\blimit\b|\b(?:don'?t|do\s+not|never)\s+let\s+me\s+(?:spend|send)\b|\bnot\s+(?:spend|send)\s+more\s+than\b|\bmax(?:imum)?\b.*\b(?:spend|send)/i.test(w);
  if (!isLimit) return null;
  const period = PERIOD(w);
  const amount = /(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:cedis?|ghs)?/i.exec(w.replace(/(?<!\d)0\d{2}\s?\d{3}\s?\d{4}(?!\d)/g, " "))?.[1];
  if (!period || !amount) return null;
  const maxMinor = Math.round(Number(amount) * 100);
  return maxMinor > 0 ? { set: { period, maxMinor } } : null;
}
