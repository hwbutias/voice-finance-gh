/**
 * Is this "money received" message real? The common scam: a fake MoMo text ("You have received
 * GHS 500…"), then a call: "I sent it by mistake, please send it back". Signs, from the text only;
 * the advice is always the same safe one: check the real balance in the network's own menu, and
 * never send "it back" yourself (a real mistaken transfer is reversed by the network).
 */
export type ScamSign = "asks_send_back" | "no_transaction_id" | "no_balance" | "callback_number" | "urgent" | "not_a_momo_message";

export function momoScamSigns(text: string): ScamSign[] {
  const t = text.replace(/\s+/g, " ");
  const signs: ScamSign[] = [];
  if (/\bby mistake\b|\bwrong(?:ly)?\s+(?:sent|transfer(?:red)?|number)|\bsend\s+(?:it|the\s+money|my\s+money)\s+back\b|\brefund\b|\breverse\b|\breturn\s+(?:it|the\s+money)\b|mfomso/i.test(t)) signs.push("asks_send_back");
  if (/\b(?:urgent(?:ly)?|immediately|right now|within \d+ (?:minutes|mins|hours))\b/i.test(t)) signs.push("urgent");
  const claimsIncoming = /\b(?:received|credited|you\s+have\s+got)\b/i.test(t);
  if (!claimsIncoming) return signs;
  if (/(?:GH[S₵¢C]|₵|¢)\s?\d/i.test(t) === false) signs.push("not_a_momo_message");
  if (!/\b(?:financial\s+transaction\s+id|transaction\s+id|trans(?:action)?\.?\s*id|txn\s*id|TID)\b/i.test(t)) signs.push("no_transaction_id");
  if (!/\bbal(?:ance)?\b/i.test(t)) signs.push("no_balance");
  // A real network message doesn't ask you to call a number back.
  if (/\b(?:call|contact|whatsapp)\b[^.]{0,30}(?:\+?233|0)[25]\d[\s-]?\d{3}[\s-]?\d{4}/i.test(t)) signs.push("callback_number");
  return signs;
}

/** Signs that make it a likely scam (not just an unusual message). */
export const looksLikeScam = (signs: readonly ScamSign[]) =>
  signs.includes("asks_send_back") || signs.includes("callback_number") || (signs.includes("no_transaction_id") && signs.includes("no_balance"));

/** "Is this real?", "is this message fake", "someone says he sent me money by mistake". */
export function asksIfReal(words: string): boolean {
  return /\bis\s+(?:this|it|that)\s+(?:message\s+|sms\s+|text\s+)?(?:real|fake|true|legit|genuine)\b|\b(?:sent|send)\s+(?:me\s+)?(?:money\s+)?by mistake\b|\bwants?\s+(?:it|the money)\s+back\b|ɛyɛ\s+nokware/i.test(words);
}
