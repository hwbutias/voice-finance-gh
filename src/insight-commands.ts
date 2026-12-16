/**
 * Questions about your own money (INS-001 part 2). Fixed keyword rules, no AI
 * and no network, like the business and agent commands: free, offline and
 * predictable. Questions only read; nothing here moves money.
 *
 *   "How much did I send to my mother last month?"   paid_to
 *   "How much did I pay Mr. Owusu this month?"        paid_to
 *   "How much did I spend on transport this week?"    spent (transport)
 *   "How much money came in last month?"              received
 *   "How much did I pay in fees?"                     fees
 *   "Anything unusual?"                               unusual
 *   "What are my regular payments?"                   recurring
 *   "How am I doing this month?" / "Summary"          summary
 *   "Download my statement for last month"            statement
 *
 * With no period named, "this month" is meant.
 *
 * Twi keywords are an unreviewed draft (PRD §11): native speakers must check them.
 */

import type { InsightCategory, InsightPeriod, Movement } from "./insights.js";

export type InsightCommand =
  | { kind: "paid_to"; period: InsightPeriod; who: string }
  | { kind: "spent"; period: InsightPeriod; category: InsightCategory | null }
  | { kind: "received"; period: InsightPeriod }
  | { kind: "fees"; period: InsightPeriod }
  | { kind: "unusual"; period: InsightPeriod }
  | { kind: "recurring"; period: InsightPeriod }
  | { kind: "summary"; period: InsightPeriod }
  | { kind: "statement"; period: InsightPeriod }
  | { kind: "unknown" };

const has = (text: string, pattern: RegExp) => pattern.test(text);
const QUESTION = /\b(how much|how many|what|did i|have i|tell me)\b|\?|s(ɛ|e)n\b|ahe\b/;

export function insightPeriodIn(text: string): InsightPeriod {
  if (has(text, /\blast month\b|bosome a (ɛ|e)twaa?m|bosome a atwam/)) return "last_month";
  if (has(text, /\b(this week|week)\b|nnaw(ɔ|o)twe/)) return "week";
  return "month";
}

const CATEGORY_WORDS: ReadonlyArray<[RegExp, InsightCategory]> = [
  [/\b(transport|trotro|taxi|uber|bolt|okada|fuel|petrol|rides?)\b|akwantu/, "transport"],
  [/\b(rent|housing|landlord)\b|dan ka/, "housing"],
  [/\b(food|groceries|chop|market|eat|eating)\b|aduane/, "food"],
  [/\b(school|fees for school|school fees|education|tuition)\b|sukuu/, "education"],
  [/\b(light|electricity|ecg|water|bills?|dstv|tv|internet|utilities)\b|kanea|nsu\b/, "utilities"],
  [/\b(airtime|data|bundle)\b/, "airtime_data"],
  [/\b(health|hospital|clinic|medicine|drugs|pharmacy|nhis)\b|ayaresa/, "health"],
  [/\b(church|tithe|offering|giving|donation|mosque)\b|asɔre/, "giving"],
  [/\b(shopping|shop|clothes|melcom|shoprite)\b|adetɔ/, "shopping"],
  [/\b(cash|agent|withdraw(al)?s?)\b/, "cash"],
];
const categoryIn = (text: string) => CATEGORY_WORDS.find(([p]) => p.test(text))?.[1] ?? null;

const PERIOD_WORDS = /\b(last|this)\s+(month|week)\b|\bin\s+(fees|total)\b|\b(today|yesterday|so far)\b|bosome.*$|nnaw(ɔ|o)twe.*$/g;

/** Who the money went to: the words after "to" / "pay" / "send", without the period or filler. */
function whoIn(text: string): string | null {
  const m = /\b(?:send|sent|give|gave|pay|paid|transfer(?:red)?)\b(?:\s+(?:money|cash))?\s+(?:to\s+)?(.+)$/.exec(text) ?? /\bto\s+(.+)$/.exec(text) ?? /(?:maa|de\s+maa)\s+(.+)$/.exec(text);
  if (!m?.[1]) return null;
  const who = m[1]
    .replace(PERIOD_WORDS, " ")
    .replace(/[?.!,]/g, " ")
    .replace(/\b(my|the|in|for|on|altogether|so far|please|me|i|did)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return who.length >= 2 ? who : null;
}

export function parseInsightCommand(input: string): InsightCommand {
  const text = input.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  if (!text) return { kind: "unknown" };
  const period = insightPeriodIn(text);

  if (has(text, /\b(statement|download|export|csv)\b/)) return { kind: "statement", period };
  if (has(text, /\b(unusual|strange|odd|weird|anything wrong|suspicious)\b|nwanwa/)) return { kind: "unusual", period };
  if (has(text, /\b(regular|recurring|every month|monthly|subscriptions?|standing)\b|daa daa|bosome biara/)) return { kind: "recurring", period };
  if (has(text, /\b(fees?|charges?|e-?levy)\b|ka a wotua/)) return { kind: "fees", period };
  if (has(text, /\b(received|receive|came in|come in|got|income|earned|money in)\b|nsa aka|sika a (ɛ|e)baa?/)) return { kind: "received", period };

  const sending = has(text, /\b(send|sent|gave|give|transfer(red)?)\b|de maa|maa\b/);
  const paying = has(text, /\b(pay|paid)\b/);
  if (sending || paying) {
    // "Send Ama 20 cedis" is an order, not a question: Insights only answers questions.
    if (!QUESTION.test(text)) return { kind: "unknown" };
    const category = categoryIn(text);
    const who = whoIn(text);
    // "paid for transport" is a category; "paid Mr. Owusu" or "sent to my mother" is a person.
    if (who && !(category && has(text, /\b(pay|paid|spend|spent) (for|on)\b/))) return { kind: "paid_to", period, who };
    if (category) return { kind: "spent", period, category };
  }
  if (has(text, /\b(spend|spent|spending|expenses?|money out|bought|buy|cost)\b|s(ɛ|e)e\b/)) return { kind: "spent", period, category: categoryIn(text) };
  if (has(text, /\b(summary|summarise|summarize|how am i doing|overview|where did my money go|where my money went|insights?)\b|nhwehwɛmu/)) return { kind: "summary", period };
  return { kind: "unknown" };
}

/** Family words, so "my mother" finds "Maame Esi Mensah (mother)". */
const RELATIONS: ReadonlyArray<[RegExp, RegExp]> = [
  [/\b(mother|mum|mom|mummy|mama|maame)\b|(ɛ|e)na\b/, /\b(mother|mum|mom|mummy|mama|maame)\b/],
  [/\b(father|dad|daddy|papa|paapa)\b|agya/, /\b(father|dad|daddy|papa|paapa)\b/],
  [/\b(sister|sis)\b|nuabaa/, /\bsister\b/],
  [/\b(brother|bro)\b|nuabarima/, /\bbrother\b/],
  [/\b(wife)\b|yere/, /\bwife\b/],
  [/\b(husband)\b|kunu/, /\bhusband\b/],
  [/\blandlord\b/, /\blandlord\b/],
];
const STOP = new Set(["mr", "mrs", "ms", "dr", "and", "to", "of", "the", "a"]);

/** Payments whose payee matches who was asked about: a family word, or every name word asked. */
export function matchPayee(movements: readonly Movement[], who: string): Movement[] {
  const asked = who.toLowerCase();
  const relation = RELATIONS.find(([said]) => said.test(asked));
  const words = asked.split(/[^a-zɛɔ0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w));
  return movements.filter((m) => {
    if (m.direction !== "out" || !m.counterparty) return false;
    const name = m.counterparty.toLowerCase();
    if (relation && relation[1].test(name)) return true;
    return words.length > 0 && words.every((w) => name.includes(w));
  });
}
