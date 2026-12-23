/**
 * The pop-up assistant's brain (assist.html, opened by holding the power button in the Android
 * app). Questions and chat are answered right in the pop-up by the AI; anything about money is
 * handed to the full app (?ask=…), where it is checked, confirmed and finished as usual. The pop-up
 * itself never prepares, confirms or sends anything.
 */

import type { ChatTurn, TextAssistant } from "../voice/assistant";
import { mentionsSecret } from "../voice/session";
import { smallTalk, soundsTwi } from "../voice/smalltalk";

export type AssistOutcome =
  /** Said and shown in the pop-up. */
  | { kind: "answer"; text: string; language: "en" | "tw" }
  /** Money or a phone menu: finished in the full app. */
  | { kind: "handoff"; words: string; summary: string | null; language: "en" | "tw" }
  /** "Bye", "that's all": the pop-up closes. */
  | { kind: "close" }
  /** "Open the app": the full app opens straight away. */
  | { kind: "open" };

/**
 * "Open the app", "open Voice Finance", "take me to the main app", "show my balance in the app"
 * would be money; this is only the bare ask to open it. Twi: "bue app no", "bue Voice Finance".
 */
export function asksToOpenApp(words: string): boolean {
  const w = words.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:please |abeg |hey |okay |ok )+/, "").replace(/ please$/, "");
  return /^(?:(?:can you |could you |i want (?:you )?to |i wan |make you )?(?:open|launch|start|go to|take me to|show me|carry me go)) (?:the |my |your )?(?:main |full |voice finance )?(?:app|application|voice finance)(?: for me)?(?: now)?$/.test(w) ||
    /^(?:bue|bue me|bue ma me) (?:app|voice finance)(?: no)?(?: ma me)?$/.test(w);
}

const NOT_MONEY = new Set(["help_request"]);

/** "GH₵20.00 to Ama" from a draft, or null. */
export function draftSummary(draft: unknown): string | null {
  if (typeof draft !== "object" || draft === null) return null;
  const d = draft as { amount_minor?: unknown; recipient?: unknown };
  const amount = typeof d.amount_minor === "number" && d.amount_minor > 0 ? `GH₵${(d.amount_minor / 100).toFixed(2)}` : null;
  const r = d.recipient as { type?: string; name?: string; national?: string } | null | undefined;
  const who = r?.name ?? r?.national ?? null;
  if (amount && who) return `${amount} to ${who}`;
  return amount ?? (who ? `To ${who}` : null);
}

const SECRET = {
  en: "Never tell anyone your PIN or a code, not even me. You type your PIN only on your network's own screen.",
  tw: "Nkyerɛ obiara wo PIN anaa code, mpo me. Wo network screen no so nko ara na wobɛkyerɛw wo PIN.",
};
const CANT = {
  en: "I can't answer that right now. Tap Open the app and ask me there.",
  tw: "Mentumi nnua saa seesei. Mia Bue app no na bisa me wɔ hɔ.",
};

export async function handleWords(words: string, assistant: TextAssistant, history: readonly ChatTurn[], name: string | null): Promise<AssistOutcome> {
  const text = words.trim();
  const tw = soundsTwi(text);
  const language: "en" | "tw" = tw ? "tw" : "en";
  if (mentionsSecret(text)) return { kind: "answer", text: SECRET[language], language };
  if (asksToOpenApp(text)) return { kind: "open" };
  if (smallTalk(text) === "goodbye") return { kind: "close" };

  const chat = async (): Promise<AssistOutcome> => {
    const answer = await assistant.chat?.(text, history, tw ? "tw" : undefined, name);
    return answer ? { kind: "answer", text: answer.reply, language: answer.language } : { kind: "answer", text: CANT[language], language };
  };

  const talk = smallTalk(text);
  if (talk && talk !== "capabilities") return chat();

  const understood = await assistant.interpret(text);
  if (!understood.ok) {
    if (understood.error === "assistant_unclear") return chat();
    return { kind: "answer", text: CANT[language], language };
  }
  const drafts = understood.drafts ?? [understood.draft];
  const intents = drafts.map((d) => (typeof d === "object" && d !== null ? String((d as { intent?: unknown }).intent) : ""));
  if (intents.length > 0 && intents.every((i) => NOT_MONEY.has(i))) return chat();
  return { kind: "handoff", words: text, summary: draftSummary(drafts[0]), language };
}
