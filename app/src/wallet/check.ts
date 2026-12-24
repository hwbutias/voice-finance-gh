/**
 * "Did Kofi send me 200?", "Has Ama sent the money?", "Did I receive 50?", "Kofi says he sent me
 * 200 by mistake": answered only from the linked MoMo messages (src/server/money-check.ts), so a
 * fake text from an ordinary number never makes a yes.
 */
import { ApiClient } from "../api/client.js";
import { amountOf, personName } from "../voice/debts";

export type ReceivedMatch = { network: "mtn" | "telecel" | "at" | null; amount_minor: number; counterparty: string | null; txn_id: string | null; message_at: string; source: "phone" | "pasted" };

export interface MoneyCheckBackend {
  received(name: string | null, amountMinor: number | null): Promise<{ linked: boolean; matches: ReceivedMatch[] } | null>;
}

export class ApiMoneyCheck implements MoneyCheckBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  async received(name: string | null, amountMinor: number | null) {
    const q = new URLSearchParams();
    if (name) q.set("name", name);
    if (amountMinor) q.set("amount_minor", String(amountMinor));
    try {
      const r = await this.client.call<{ linked: boolean; matches: ReceivedMatch[] }>("GET", `/wallet-check?${q.toString()}`);
      return r.ok ? r.body : null;
    } catch {
      return null;
    }
  }
}

export type ReceivedAsk = { name: string | null; amountMinor: number | null; mistake: boolean };

const A = "((?:gh₵|ghs|₵)?\\s*\\d{1,7}(?:\\.\\d{1,2})?\\s*(?:cedis?|ghs|ghana\\s+cedis)?)";
const N = "([A-Za-zɛɔ'][A-Za-zɛɔ' -]{0,38}?)";
const THE_MONEY = "(?:the\\s+money|the\\s+momo|money|momo|it|that|anything)";

/** Whether some words ask if money really came in, or null. */
export function receivedIn(words: string): ReceivedAsk | null {
  const w = words.trim().replace(/\s+/g, " ").replace(/[?.!]+$/, "");
  const mistake = /\bby\s+mistake\b|\bwrong(?:ly)?\b|\bsend\s+it\s+back\b|\breverse\b/i.test(w);
  const tries: Array<[RegExp, "na" | "an" | "a" | "n"]> = [
    // "did Kofi send me 200", "has Kofi sent me the money", "did Kofi pay me 50"
    [new RegExp(`^(?:did|has|have)\\s+${N}\\s+(?:send|sent|pay|paid|transfer|transferred|momo(?:ed)?)\\s+(?:me\\s+)?(?:${A}|${THE_MONEY})(?:\\s+(?:yet|already))?$`, "i"), "na"],
    // "did I receive 200 from Kofi", "did I get money from Kofi", "have I received anything from Ama"
    [new RegExp(`^(?:did|have)\\s+i\\s+(?:receive|received|get|got)\\s+(?:${A}|${THE_MONEY})\\s+from\\s+${N}(?:\\s+(?:yet|already))?$`, "i"), "an"],
    // "did I receive 50", "did anyone send me 50", "did someone send me money"
    [new RegExp(`^(?:did|have)\\s+i\\s+(?:receive|received|get|got)\\s+${A}(?:\\s+(?:yet|today|already))?$`, "i"), "a"],
    [new RegExp(`^(?:did|has)\\s+(?:anyone|anybody|someone|somebody)\\s+(?:send|sent|paid|pay)\\s+me\\s+${A}$`, "i"), "a"],
    // "Kofi says he sent me 200 by mistake", "someone says they sent me 300 wrongly"
    [new RegExp(`^${N}\\s+(?:says?|said|claims?|claimed|is\\s+saying)\\s+(?:that\\s+)?(?:he|she|they|it)\\s+(?:sent|paid|transferred)\\s+(?:me\\s+)?${A}.*$`, "i"), "na"],
    // "is the 200 from Kofi real", "is this 200 cedis from Kofi true"
    [new RegExp(`^is\\s+(?:the|this|that)\\s+${A}\\s+from\\s+${N}\\s+(?:real|true|genuine)$`, "i"), "an"],
  ];
  for (const [re, order] of tries) {
    const m = re.exec(w);
    if (!m) continue;
    const rawName = order === "na" ? m[1] : order === "an" ? m[m.length - 1] : undefined;
    const rawAmount = order === "na" ? m[2] : order === "an" || order === "a" ? m[1] : undefined;
    const someone = rawName && /^(?:someone|somebody|anyone|anybody|a\s+stranger|a\s+man|a\s+woman|a\s+lady|a\s+guy)$/i.test(rawName.trim());
    const name = someone ? null : personName(rawName);
    if (rawName && !name && !someone) continue;
    return { name, amountMinor: amountOf(rawAmount), mistake };
  }
  return null;
}
