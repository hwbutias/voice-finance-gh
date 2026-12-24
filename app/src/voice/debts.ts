/**
 * Who owes the person money, and whom they owe, from the chat (src/server/debts.ts):
 * "Ama owes me 50", "I lent Kofi 100", "I owe Esi 20", "I borrowed 30 from Yaw", "Ama paid me 20",
 * "Ama paid me back", "I paid Esi back", "who owes me", "my debts", "forget what Ama owes me".
 * Twi: "Ama de me ka 50" (Ama owes me 50), "Mede Kofi ka 20" (I owe Kofi 20).
 * No money moves and nobody is contacted: it's the person's own record.
 */
import { ApiClient } from "../api/client.js";

export type Debt = { id: string; name: string; direction: "owed_to_me" | "i_owe"; amount_minor: number; paid_minor: number; created_at: string; settled_at: string | null };
export type DebtError = "unreachable" | "too_many" | "too_large" | "settled" | "not_found";

export interface DebtsBackend {
  list(): Promise<{ open: Debt[]; settled: Debt[] } | null>;
  create(name: string, direction: Debt["direction"], amountMinor: number): Promise<{ debt: Debt; added: boolean } | { error: DebtError }>;
  pay(id: string, amountMinor: number): Promise<{ debt: Debt; paid_minor: number } | { error: DebtError }>;
  remove(id: string): Promise<boolean>;
}

export class ApiDebts implements DebtsBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  private async send<T>(method: string, path: string, body?: unknown): Promise<T | { error: DebtError }> {
    try {
      const r = await this.client.call<T & { error?: string }>(method, path, body);
      if (r.ok) return r.body;
      const code = (r.body as { error?: string } | undefined)?.error;
      return { error: code === "too_many" || code === "too_large" || code === "settled" || code === "not_found" ? code : "unreachable" };
    } catch {
      return { error: "unreachable" };
    }
  }
  async list() {
    const r = await this.send<{ open: Debt[]; settled: Debt[] }>("GET", "/debts");
    return "error" in r ? null : r;
  }
  create(name: string, direction: Debt["direction"], amountMinor: number) {
    return this.send<{ debt: Debt; added: boolean }>("POST", "/debts", { name, direction, amount_minor: amountMinor });
  }
  pay(id: string, amountMinor: number) {
    return this.send<{ debt: Debt; paid_minor: number }>("POST", `/debts/${encodeURIComponent(id)}/payments`, { amount_minor: amountMinor });
  }
  async remove(id: string) {
    const r = await this.send<{ removed: boolean }>("DELETE", `/debts/${encodeURIComponent(id)}`);
    return !("error" in r);
  }
}

const AMOUNT = /^(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:cedis?|ghs|ghana\s+cedis|sidi)?$/i;
/** "50", "GH₵50", "50 cedis" → pesewas. */
export function amountOf(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = AMOUNT.exec(raw.trim());
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

const NOT_NAMES = /^(?:i|me|my|you|he|she|they|we|him|her|them|someone|somebody|the|a|an|it|that|this|mtn|momo|the bank|bank|money|everyone)$/i;
/** "ama" → "Ama"; null for words that aren't a person's name. */
export function personName(raw: string | undefined): string | null {
  if (!raw) return null;
  const n = raw
    .trim()
    .replace(/[.!?,]+$/g, "")
    .replace(/^(?:my\s+friend|my)\s+/i, "")
    .trim();
  if (!n || n.length > 40 || /\d/.test(n) || n.split(/\s+/).length > 3 || NOT_NAMES.test(n)) return null;
  return n
    .split(/\s+/)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

export type DebtAsk =
  | { create: { name: string; direction: Debt["direction"]; amountMinor: number } }
  | { pay: { name: string; direction: Debt["direction"]; amountMinor: number | null } }
  | { list: Debt["direction"] | "all" }
  | { remove: string };

const N = "([A-Za-zɛɔƐƆ'][A-Za-zɛɔƐƆ' -]{0,38}?)";
const A = "((?:gh₵|ghs|₵)?\\s*\\d{1,7}(?:\\.\\d{1,2})?\\s*(?:cedis?|ghs|ghana\\s+cedis|sidi)?)";
const rx = (s: string) => new RegExp(`^(?:please\\s+)?${s}[.!?]*$`, "i");

const CREATE: Array<[RegExp, Debt["direction"], "na" | "an"]> = [
  [rx(`${N}\\s+(?:owes|is\\s+owing|still\\s+owes)\\s+me\\s+${A}`), "owed_to_me", "na"],
  [rx(`i\\s+(?:lent|loaned)\\s+${N}\\s+${A}`), "owed_to_me", "na"],
  [rx(`i\\s+gave\\s+${N}\\s+${A}\\s+(?:as\\s+a\\s+loan|on\\s+loan|to\\s+pay\\s+back|on\\s+credit)`), "owed_to_me", "na"],
  [rx(`i\\s+(?:lent|loaned)\\s+${A}\\s+to\\s+${N}`), "owed_to_me", "an"],
  [rx(`${N}\\s+borrowed\\s+${A}\\s+from\\s+me`), "owed_to_me", "na"],
  [rx(`${N}\\s+de\\s+me\\s+ka\\s+${A}`), "owed_to_me", "na"],
  [rx(`i\\s+(?:owe|am\\s+owing|still\\s+owe)\\s+${N}\\s+${A}`), "i_owe", "na"],
  [rx(`i'm\\s+owing\\s+${N}\\s+${A}`), "i_owe", "na"],
  [rx(`i\\s+borrowed\\s+${A}\\s+from\\s+${N}`), "i_owe", "an"],
  [rx(`mede\\s+${N}\\s+ka\\s+${A}`), "i_owe", "na"],
];
const PAY: Array<[RegExp, Debt["direction"], "na" | "an"]> = [
  [rx(`${N}\\s+(?:has\\s+)?(?:paid|returned|gave)\\s+(?:me\\s+)?(?:back\\s+)?${A}(?:\\s+back)?`), "owed_to_me", "na"],
  [rx(`${N}\\s+(?:has\\s+)?(?:paid|returned|gave)\\s+(?:me\\s+)?back\\s+${A}`), "owed_to_me", "na"],
  [rx(`${N}\\s+(?:has\\s+)?paid\\s+(?:me\\s+)?(?:back|everything|it\\s+all|in\\s+full)(?:\\s+(?:everything|in\\s+full))?`), "owed_to_me", "na"],
  [rx(`i(?:\\s+have|'ve)?\\s+(?:paid|returned|gave)\\s+${N}\\s+back\\s+${A}`), "i_owe", "na"],
  [rx(`i(?:\\s+have|'ve)?\\s+(?:paid|returned|gave)\\s+${N}\\s+${A}\\s+back`), "i_owe", "na"],
  [rx(`i(?:\\s+have|'ve)?\\s+paid\\s+back\\s+${N}\\s+${A}`), "i_owe", "na"],
  [rx(`i(?:\\s+have|'ve)?\\s+paid\\s+${N}\\s+back(?:\\s+(?:everything|in\\s+full))?`), "i_owe", "na"],
  [rx(`i(?:\\s+have|'ve)?\\s+paid\\s+back\\s+${N}`), "i_owe", "na"],
];

/** What some words ask about debts, or null. */
export function debtIn(words: string): DebtAsk | null {
  const w = words.trim().replace(/\s+/g, " ");
  if (/^(?:show\s+|see\s+|list\s+)?(?:my\s+)?(?:debts|ious|loans|money\s+owed|who\s+owes\s+(?:me|who)|who\s+owes\s+me\s+money|ka\s+a\s+(?:me\s+)?de\s+nkurɔfoɔ)\??$/i.test(w))
    return { list: /^(?:show\s+|see\s+|list\s+)?(?:my\s+)?(?:debts|ious|loans)\??$/i.test(w) ? "all" : "owed_to_me" };
  if (/^(?:who\s+do\s+i\s+owe(?:\s+money)?|what\s+do\s+i\s+owe|how\s+much\s+do\s+i\s+owe)\??$/i.test(w)) return { list: "i_owe" };
  const del = /^(?:please\s+)?(?:forget|delete|remove|clear|cancel)\s+(?:what\s+)?(.+?)(?:'s|’s)?\s+(?:debt|loan|owes\s+me|i\s+owe|iou)\.?$/i.exec(w) ?? /^(?:please\s+)?(?:forget|delete|remove|clear)\s+what\s+i\s+owe\s+(.+?)\.?$/i.exec(w);
  if (del) {
    const name = personName(del[1]!.replace(/^what\s+/i, ""));
    return name ? { remove: name } : null;
  }
  for (const [re, direction, order] of CREATE) {
    const m = re.exec(w);
    if (!m) continue;
    const name = personName(order === "na" ? m[1] : m[2]);
    const amount = amountOf(order === "na" ? m[2] : m[1]);
    if (name && amount) return { create: { name, direction, amountMinor: amount } };
  }
  for (const [re, direction] of PAY) {
    const m = re.exec(w);
    if (!m) continue;
    const name = personName(m[1]);
    if (!name) continue;
    return { pay: { name, direction, amountMinor: m[2] !== undefined ? amountOf(m[2]) : null } };
  }
  return null;
}

/** The open record a name means (same name, or one name inside the other), among one direction. */
export function findDebt(open: readonly Debt[], name: string, direction?: Debt["direction"]): Debt | null {
  const n = name.toLowerCase();
  const pool = direction ? open.filter((d) => d.direction === direction) : open;
  const exact = pool.filter((d) => d.name.toLowerCase() === n);
  if (exact.length === 1) return exact[0]!;
  const near = pool.filter((d) => d.name.toLowerCase().split(/\s+/).includes(n) || n.split(/\s+/).includes(d.name.toLowerCase()));
  return near.length === 1 ? near[0]! : null;
}
