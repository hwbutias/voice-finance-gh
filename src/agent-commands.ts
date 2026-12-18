/**
 * Agent voice and typed commands (PRD §19.1, AGENT-001).
 *
 * Fixed keyword rules, no AI and no network: an agent's commands are few and
 * predictable, so this costs nothing and works offline. Commands that move
 * money only PREPARE them: the agent still checks the form and records the
 * transaction, which stays pending until the network confirms.
 *
 *   "How much MTN float do I have?"            float
 *   "How much have I earned today?"            earnings
 *   "Reconcile today's transactions"           reconcile (the agent counts the cash)
 *   "Deposit 500 cedis into 024 412 3456"      cash_in, prepared
 *   "Withdraw 200 cedis for this customer"     cash_out, prepared
 *   "Alert me when my Telecel float reaches 500 cedis"   float alert
 */

import type { AgentNetwork } from "./agent.js";
import { parseCedis, type Pesewas } from "./money.js";
import { normalizeGhanaPhone } from "./phone.js";

export type AgentCommand =
  | { kind: "float"; network: AgentNetwork | null }
  | { kind: "earnings" }
  | { kind: "reconcile" }
  | {
      kind: "cash";
      direction: "cash_in" | "cash_out";
      amount: Pesewas | null;
      /** National format ("0244123456"), or null if no valid number was said. */
      phone: string | null;
      network: AgentNetwork | null;
      /** True when the network was guessed from the number's prefix, not said. */
      networkGuessed: boolean;
    }
  | { kind: "alert"; network: AgentNetwork | null; threshold: Pesewas | null }
  | { kind: "unknown" };

const NETWORK_WORDS: ReadonlyArray<[RegExp, AgentNetwork]> = [
  [/\b(mtn|momo)\b/i, "mtn"],
  [/\b(telecel|vodafone|voda)\b/i, "telecel"],
  [/\b(airtel\s*tigo|airteltigo|at\s+money|tigo|airtel)\b|\bAT\b/, "at"],
];

/**
 * The network a Ghana number was first issued on, by prefix. Numbers can be
 * moved to another network, so this is only a suggestion the agent checks.
 */
const PREFIXES: Readonly<Record<string, AgentNetwork>> = {
  "024": "mtn", "025": "mtn", "053": "mtn", "054": "mtn", "055": "mtn", "059": "mtn",
  "020": "telecel", "050": "telecel",
  "026": "at", "027": "at", "056": "at", "057": "at",
};

export function networkOfNumber(national: string): AgentNetwork | null {
  return PREFIXES[national.slice(0, 3)] ?? null;
}

const PHONE = /(?:\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/;

function networkNamed(text: string): AgentNetwork | null {
  return NETWORK_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
}

/** "500 cedis", "GH₵1,000", "500" (phone numbers are not amounts). */
function amountIn(text: string): Pesewas | null {
  const m = /(?:gh₵|ghs|₵)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:\.\d{1,2})?)/i.exec(text.replace(PHONE, " "));
  if (!m) return null;
  const parsed = parseCedis(m[1]!.replace(/,/g, ""));
  return parsed.ok && parsed.pesewas > 0 ? parsed.pesewas : null;
}

export function parseAgentCommand(input: string): AgentCommand {
  const text = input.trim();
  // Twi: "bɔ me amanneɛ" (let me know). Draft keyword, for native-speaker review.
  if (/\b(alert|notify|warn|tell)\s+me\b|\bset\s+(?:an?\s+)?alert\b|b(ɔ|o)\s+me\s+amanne(ɛ|e)/i.test(text)) {
    return { kind: "alert", network: networkNamed(text), threshold: amountIn(text) };
  }
  if (/\breconcil/i.test(text)) return { kind: "reconcile" };
  if (/\b(earn(?:ed|ings)?|commissions?|made|manya)\b/i.test(text)) return { kind: "earnings" };
  // Twi: "de sika gu mu" (put money in), "yi sika" (take money out).
  const cashIn = /\b(deposit|cash[\s-]?in)\b|\bde\s+sika\s+gu\b/i.test(text);
  const cashOut = /\b(withdraw(?:al)?|cash[\s-]?out)\b|\byi\s+sika\b/i.test(text);
  if (cashIn !== cashOut) {
    const said = PHONE.exec(text)?.[0];
    const phone = said ? normalizeGhanaPhone(said) : null;
    const national = phone?.ok ? phone.phone.national : null;
    const named = networkNamed(text.replace(PHONE, " "));
    const guessed = !named && national ? networkOfNumber(national) : null;
    return { kind: "cash", direction: cashIn ? "cash_in" : "cash_out", amount: amountIn(text), phone: national, network: named ?? guessed, networkGuessed: !named && guessed !== null };
  }
  if (/\bfloat\b/i.test(text)) return { kind: "float", network: networkNamed(text) };
  return { kind: "unknown" };
}
