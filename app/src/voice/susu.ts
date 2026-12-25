/**
 * Susu from the chat (src/server/susu.ts): "I pay 50 into my susu every week", "I contribute 20
 * daily to Auntie Akos's susu", "I paid my susu", "I paid 50 into the office susu", "my susu",
 * "I got my susu money, 1000", "remove my susu".
 * The money stays with the group or collector; this only keeps count.
 */
import { ApiClient } from "../api/client.js";
import { amountOf, personName } from "./debts";

export type Susu = {
  id: string;
  name: string;
  amount_minor: number;
  frequency: "daily" | "weekly" | "monthly";
  collector: string | null;
  payout_on: string | null;
  paid_out_minor: number | null;
  paid_in_minor: number;
  contributions: number;
  last_paid_at: string | null;
  created_at: string;
};

export interface SusuBackend {
  list(): Promise<Susu[] | null>;
  start(name: string, amountMinor: number, frequency: Susu["frequency"], collector: string | null): Promise<{ susu: Susu; updated: boolean } | null>;
  contribute(id: string, amountMinor: number): Promise<Susu | null>;
  payout(id: string, amountMinor: number): Promise<Susu | null>;
  remove(id: string): Promise<boolean>;
}

export class ApiSusu implements SusuBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  private async send<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    try {
      const r = await this.client.call<T>(method, path, body);
      return r.ok ? r.body : null;
    } catch {
      return null;
    }
  }
  async list() {
    return (await this.send<{ susu: Susu[] }>("GET", "/susu"))?.susu ?? null;
  }
  start(name: string, amountMinor: number, frequency: Susu["frequency"], collector: string | null) {
    return this.send<{ susu: Susu; updated: boolean }>("POST", "/susu", { name, amount_minor: amountMinor, frequency, collector });
  }
  async contribute(id: string, amountMinor: number) {
    return (await this.send<{ susu: Susu }>("POST", `/susu/${encodeURIComponent(id)}/contributions`, { amount_minor: amountMinor }))?.susu ?? null;
  }
  async payout(id: string, amountMinor: number) {
    return (await this.send<{ susu: Susu }>("POST", `/susu/${encodeURIComponent(id)}/payout`, { amount_minor: amountMinor }))?.susu ?? null;
  }
  async remove(id: string) {
    return (await this.send<{ removed: boolean }>("DELETE", `/susu/${encodeURIComponent(id)}`)) !== null;
  }
}

export type SusuAsk =
  | { start: { name: string; amountMinor: number; frequency: Susu["frequency"]; collector: string | null } }
  | { paid: { which: string | null; amountMinor: number | null } }
  | { payout: { which: string | null; amountMinor: number } }
  | { remove: string | null }
  | { list: true };

const SUSU = /\b(?:susu|sou-?sou|esusu)\b/i;
const AMOUNT = /(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:cedis?|ghs|ghc)?/i;
const FREQ = (w: string): Susu["frequency"] | null =>
  /\b(?:daily|every\s*day|each\s+day|a\s+day|per\s+day)\b/i.test(w) ? "daily" : /\b(?:weekly|every\s+week|each\s+week|a\s+week|per\s+week|every\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(w) ? "weekly" : /\b(?:monthly|every\s+month|each\s+month|a\s+month|per\s+month)\b/i.test(w) ? "monthly" : null;

/** "the office susu" → "Office"; "Auntie Akos's susu" → "Auntie Akos"; "my susu" → null. */
function susuName(w: string): string | null {
  const m = /\b(?:the|our)\s+([a-z][a-z' ]{1,30}?)\s+(?:susu|sou-?sou|esusu)\b/i.exec(w) ?? /\b([a-z][a-z ]{1,30}?)'s\s+(?:susu|sou-?sou|esusu)\b/i.exec(w);
  if (!m) return null;
  const n = m[1]!.trim().replace(/^(?:my|the|our|to|into|in|for)\s+/i, "");
  if (!n || /^(?:my|the|our)$/i.test(n)) return null;
  return n.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function susuIn(words: string): SusuAsk | null {
  const w = words.trim().replace(/[?.!]+$/, "");
  if (!SUSU.test(w)) return null;
  if (/^(?:show\s+|check\s+)?(?:my\s+)?(?:susu|sou-?sou|esusu)s?$|^how\s+much\s+(?:have\s+i|did\s+i)\s+(?:paid|pay|put|contributed?)\s+(?:in(?:to)?|to)\s+(?:my\s+|the\s+)?(?:susu|sou-?sou|esusu)|^how(?:'s|\s+is)\s+my\s+(?:susu|sou-?sou|esusu)$/i.test(w)) return { list: true };
  // The money: the figure with cedis/GHS/₵ if one has it; never a head count ("5 people", "10 members").
  const plain = w.replace(/\b(?:susu|sou-?sou|esusu)\b/gi, " ").replace(/\b\d+\s+(?:people|persons?|members?|of\s+us|friends|women|men)\b/gi, " ");
  const marked = /(?:gh₵|ghs|ghc|₵)\s*(\d{1,7}(?:\.\d{1,2})?)|(\d{1,7}(?:\.\d{1,2})?)\s*(?:cedis?|ghs|ghc)\b/i.exec(plain);
  const amount = amountOf(marked ? (marked[1] ?? marked[2]) : AMOUNT.exec(plain)?.[1]);
  if (/\b(?:remove|delete|stop|forget|cancel|left|quit)\b/i.test(w)) return { remove: susuName(w) };
  // "I got my susu money, 1000", "my turn: I collected 1000 from the susu", "I received my susu".
  if (/\b(?:got|received|collected|took|it'?s\s+my\s+turn|my\s+turn)\b/i.test(w) && !/\b(?:paid|pay|contribute)\b/i.test(w)) return amount === null ? null : { payout: { which: susuName(w), amountMinor: amount } };
  const freq = FREQ(w);
  const collector = /\b(?:to|with)\s+([a-z][a-z ]{1,30}?)(?:'s)?\s+(?:susu|sou-?sou|esusu)\b/i.exec(w)?.[1] ?? /\b(?:susu|sou-?sou|esusu)\s+(?:with|to)\s+([a-z][a-z ]{1,30})$/i.exec(w)?.[1] ?? /\b(?:to|with)\s+([a-z][a-z ]{1,30}?)\s*$/i.exec(w.replace(/\b(?:daily|weekly|monthly|(?:every|each|a|per)\s+(?:day|week|month))\b/gi, " ").trim())?.[1] ?? null;
  // A repeating amount: a susu being started (or changed).
  if (freq && amount !== null && /\b(?:pay|contribute|put|save|do|join(?:ed)?|start(?:ed)?|in)\b/i.test(w)) {
    const who = collector ? personName(collector.replace(/^(?:my|the)\s+/i, "")) ?? collector.trim().replace(/\b\w/g, (c) => c.toUpperCase()) : null;
    const name = susuName(w) ?? (who ? `${who}` : "Susu");
    return { start: { name, amountMinor: amount, frequency: freq, collector: who } };
  }
  // "I paid my susu", "I paid 50 into the office susu", "I've contributed to susu today".
  if (/\b(?:paid|i\s+pay|contributed|put|gave)\b/i.test(w)) return { paid: { which: susuName(w), amountMinor: amount } };
  return null;
}

/** The susu meant: by name when one was said; otherwise the only one. Never a guess between two. */
export function findSusu(all: readonly Susu[], which: string | null): Susu | null {
  if (which) {
    const k = which.toLowerCase();
    const hits = all.filter((s) => s.name.toLowerCase().includes(k) || (s.collector ?? "").toLowerCase().includes(k));
    return hits.length === 1 ? hits[0]! : null;
  }
  return all.length === 1 ? all[0]! : null;
}
