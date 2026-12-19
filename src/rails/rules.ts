/**
 * PendingRuleIntent: "when my balance is below X, remind me to send Y". It only ever produces a
 * reminder that opens a pre-filled confirmation card. Nothing moves without the person confirming
 * and approving with their own PIN on the network's or bank's screen.
 */
import type { PendingRuleIntent, RuleDraft } from "./types.js";

/** A balance the person or a provider reported. Null: unknown, so the rule doesn't fire. */
export function evaluateRule(rule: PendingRuleIntent, balanceGhs: number | null, nowIso: string): RuleDraft | null {
  if (balanceGhs === null || !(balanceGhs < rule.when.belowGhs)) return null;
  if (rule.lastFiredIso && Date.parse(nowIso) - Date.parse(rule.lastFiredIso) < rule.cooldownHours * 3_600_000) return null;
  const what = "type" in rule.then.intent ? rule.then.intent.type : rule.then.intent.direction;
  const amount = rule.then.intent.amountGhs;
  return {
    ruleId: rule.ruleId,
    action: "OPEN_CONFIRMATION_CARD",
    intent: rule.then.intent,
    notify: rule.then.notify,
    message: `Your balance is below GH₵${rule.when.belowGhs.toFixed(2)}. Ready when you are: ${what}${amount !== null ? ` GH₵${amount.toFixed(2)}` : ""}. Check it and confirm.`,
  };
}
