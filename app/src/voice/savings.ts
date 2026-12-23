/**
 * Savings goals from the chat (src/server/savings-goals.ts): "Save 500 cedis for school fees by
 * March", "I saved 50 for school fees", "I took 20 from school fees", "My goals", "Delete my
 * school fees goal". The money stays where the person keeps it; the app only keeps count.
 */
import { ApiClient } from "../api/client.js";

export type SavingsGoal = { id: string; name: string; target_minor: number; saved_minor: number; due_on: string | null; created_at: string };
export type GoalError = "unreachable" | "more_than_saved" | "too_many_goals" | "not_found";

export interface SavingsGoalsBackend {
  list(): Promise<SavingsGoal[] | null>;
  create(name: string, targetMinor: number, dueOn: string | null): Promise<{ goal: SavingsGoal; updated: boolean } | { error: GoalError }>;
  add(id: string, amountMinor: number): Promise<{ goal: SavingsGoal } | { error: GoalError }>;
  remove(id: string): Promise<boolean>;
}

export class ApiSavingsGoals implements SavingsGoalsBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  private async send<T>(method: string, path: string, body?: unknown): Promise<T | { error: GoalError }> {
    try {
      const r = await this.client.call<T & { error?: string }>(method, path, body);
      if (r.ok) return r.body;
      const code = (r.body as { error?: string } | undefined)?.error;
      return { error: code === "more_than_saved" || code === "too_many_goals" || code === "not_found" ? code : "unreachable" };
    } catch {
      return { error: "unreachable" };
    }
  }
  async list() {
    const r = await this.send<{ goals: SavingsGoal[] }>("GET", "/savings-goals");
    return "error" in r ? null : r.goals;
  }
  create(name: string, targetMinor: number, dueOn: string | null) {
    return this.send<{ goal: SavingsGoal; updated: boolean }>("POST", "/savings-goals", { name, target_minor: targetMinor, due_on: dueOn });
  }
  add(id: string, amountMinor: number) {
    return this.send<{ goal: SavingsGoal }>("POST", `/savings-goals/${encodeURIComponent(id)}/entries`, { amount_minor: amountMinor });
  }
  async remove(id: string) {
    const r = await this.send<{ removed: boolean }>("DELETE", `/savings-goals/${encodeURIComponent(id)}`);
    return !("error" in r);
  }
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthOf = (w: string) => MONTHS.findIndex((m) => m.startsWith(w.toLowerCase().slice(0, 3)) && w.length >= 3);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** "by March", "by 25 December", "by Christmas", "by the end of the year", "in 3 months". */
export function dueDateIn(words: string, now: Date): string | null {
  const w = words.toLowerCase();
  const y = now.getUTCFullYear();
  const future = (m: number, d: number | null) => {
    let date = new Date(Date.UTC(y, m, d ?? 1));
    if (d === null) date = new Date(Date.UTC(y, m + 1, 0)); // the month's last day
    if (date.getTime() < now.getTime()) date = d === null ? new Date(Date.UTC(y + 1, m + 1, 0)) : new Date(Date.UTC(y + 1, m, d));
    return iso(date);
  };
  if (/\bby\s+christmas\b/.test(w)) return future(11, 25);
  if (/\bby\s+(?:the\s+)?end\s+of\s+(?:the\s+)?year\b/.test(w)) return future(11, 31);
  const inN = /\bin\s+(\d{1,2})\s+(week|month)s?\b/.exec(w);
  if (inN) {
    const n = Number(inN[1]);
    return iso(inN[2] === "week" ? new Date(now.getTime() + n * 7 * 86_400_000) : new Date(Date.UTC(y, now.getUTCMonth() + n, now.getUTCDate())));
  }
  const dayMonth = /\bby\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,})\b/.exec(w);
  if (dayMonth && monthOf(dayMonth[2]!) >= 0) return future(monthOf(dayMonth[2]!), Number(dayMonth[1]));
  const monthDay = /\bby\s+([a-z]{3,})\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(w);
  if (monthDay && monthOf(monthDay[1]!) >= 0) return future(monthOf(monthDay[1]!), Number(monthDay[2]));
  const month = /\bby\s+(?:the\s+end\s+of\s+)?([a-z]{3,})\b/.exec(w);
  if (month && monthOf(month[1]!) >= 0) return future(monthOf(month[1]!), null);
  return null;
}

const AMOUNT = /(?:gh₵|ghs|₵)\s*(\d{1,7}(?:\.\d{1,2})?)|(\d{1,7}(?:\.\d{1,2})?)\s*(?:cedis?|ghs|ghana\s+cedis)?/i;
const amountIn = (w: string): number | null => {
  const m = AMOUNT.exec(w.replace(/(?<!\d)0\d{2}\s?\d{3}\s?\d{4}(?!\d)/g, " "));
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/** "my school fees goal" → "School fees". */
export function goalName(raw: string): string | null {
  const n = raw
    .replace(/\b(?:by|in)\s+.*$/i, "")
    .replace(/[.!?,]+$/g, "")
    .replace(/^\s*(?:my|the|a|an|our)\s+/i, "")
    .replace(/\s+(?:goal|savings?|fund|account)\s*$/i, "")
    .replace(/^\s*(?:my|the)\s+/i, "")
    .trim();
  if (!n || n.length > 40 || /\d{3,}/.test(n)) return null;
  return n[0]!.toUpperCase() + n.slice(1);
}

export type GoalAsk =
  | { create: { name: string; targetMinor: number; dueOn: string | null } }
  | { add: { name: string; amountMinor: number } }
  | { list: true }
  | { remove: string };

/** What some words ask about savings goals, or null. */
export function goalIn(words: string, now: Date = new Date()): GoalAsk | null {
  const w = words.trim();
  if (/^(?:show\s+|what\s+are\s+|see\s+)?(?:my\s+)?(?:savings?\s+)?goals\??$|^my\s+savings\??$|^how\s+much\s+have\s+i\s+saved\??$|^how\s+are\s+my\s+(?:savings?\s+)?goals\??$|^me\s+botae[ɛe]\??$/i.test(w)) return { list: true };
  const del = /^(?:please\s+)?(?:delete|remove|cancel|stop|close)\s+(.+?)\s+(?:savings?\s+)?goal\.?$/i.exec(w);
  if (del && amountIn(del[1]!) === null) {
    const name = goalName(del[1]!);
    return name ? { remove: name } : null;
  }
  // Took some out: "I took 20 from school fees", "take out 50 from my Christmas savings".
  const out = /\b(?:i\s+)?(?:took|take|used|use|spent|withdrew|withdraw)\s+(?:out\s+)?(.+?)\s+(?:out\s+)?(?:from|of)\s+(?:my\s+)?(.+)$/i.exec(w);
  if (out && /\bsavings?\b|\bgoal\b/i.test(w)) {
    const amount = amountIn(out[1]!);
    const name = goalName(out[2]!);
    if (amount && name) return { add: { name, amountMinor: -amount } };
  }
  // Put some aside: "I saved 50 for school fees", "add 50 to my school fees goal".
  const saved = /\b(?:i\s+(?:have\s+|'ve\s+|just\s+)?(?:saved|put\s+aside|set\s+aside|kept)|(?:add|put)\s+(?:another\s+)?)(.+?)\s+(?:for|to|towards|into|in)\s+(?:my\s+)?(.+)$/i.exec(w);
  if (saved) {
    const amount = amountIn(saved[1]!);
    const name = goalName(saved[2]!);
    // "add"/"put" alone needs the word goal or savings, so "add Ama to my recipients" isn't one.
    if (amount && name && (/\bsaved|aside|kept\b/i.test(w) || /\bgoal\b|\bsavings?\b/i.test(w))) return { add: { name, amountMinor: amount } };
  }
  // A new goal: "Save 500 cedis for school fees by March", "savings goal of 300 for rent", "mekora 200 ma Christmas".
  const goal = /\b(?:save|saving|savings\s+goal|goal|kora)\b(?:\s+of)?\s+(.+?)\s+(?:for|towards|ma)\s+(.+)$/i.exec(w);
  if (goal && !/\bevery\b|\beach\b/i.test(w)) {
    const amount = amountIn(goal[1]!);
    const name = goalName(goal[2]!);
    if (amount && name) return { create: { name, targetMinor: amount, dueOn: dueDateIn(w, now) } };
  }
  return null;
}

/** About how much to put aside each week to reach the goal by its date (null: no date, or reached). */
export function perWeek(goal: { target_minor: number; saved_minor: number; due_on: string | null }, now: Date): number | null {
  if (!goal.due_on) return null;
  const left = goal.target_minor - goal.saved_minor;
  if (left <= 0) return null;
  const weeks = Math.max(1, Math.floor((Date.parse(`${goal.due_on}T23:59:59Z`) - now.getTime()) / (7 * 86_400_000)));
  return Math.ceil(left / weeks / 100) * 100;
}

/** The goal a name means (same words, ignoring case), or null. */
export function findGoal<G extends { name: string }>(goals: readonly G[], name: string): G | null {
  const n = name.toLowerCase();
  return goals.find((g) => g.name.toLowerCase() === n) ?? goals.find((g) => g.name.toLowerCase().includes(n) || n.includes(g.name.toLowerCase())) ?? null;
}
