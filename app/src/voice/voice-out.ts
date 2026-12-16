/**
 * Spoken replies (PRD LANG-03: voice responses), behind a small interface so
 * the voice service can be swapped (Twi voices need a specialised service).
 *
 * BrowserVoice uses the browser's built-in voices (speechSynthesis): free.
 * Only English is spoken for now: no browser has a Twi voice, and reading Twi
 * with an English voice would be wrong. In Twi the reply is shown, not spoken.
 *
 * Discreet audio (PRD: crowded markets): replies can be muted, and when the
 * user has hidden their balances, balances are never read aloud.
 */

import { assistantText, type Language } from "../i18n";
import type { AssistantMessage } from "./session";

export interface SpeechOutput {
  readonly available: boolean;
  speak(text: string): void;
  /** Stop talking now (before listening, so the microphone doesn't hear us). */
  stop(): void;
}

type Synth = {
  speak(u: unknown): void;
  cancel(): void;
  getVoices(): Array<{ lang: string; name: string }>;
};
type UtteranceCtor = new (text: string) => { lang: string; voice: unknown; rate: number };

export class BrowserVoice implements SpeechOutput {
  private readonly synth: Synth | null;
  private readonly Utterance: UtteranceCtor | null;

  constructor() {
    const w = typeof window === "undefined" ? undefined : (window as unknown as { speechSynthesis?: Synth; SpeechSynthesisUtterance?: UtteranceCtor });
    this.synth = w?.speechSynthesis ?? null;
    this.Utterance = w?.SpeechSynthesisUtterance ?? null;
  }

  get available(): boolean {
    return this.synth !== null && this.Utterance !== null;
  }

  speak(text: string): void {
    if (!this.synth || !this.Utterance) return;
    this.synth.cancel();
    const utterance = new this.Utterance(text);
    const voices = this.synth.getVoices();
    // Prefer a Ghanaian English voice, then British, then any English.
    const voice = voices.find((v) => v.lang === "en-GH") ?? voices.find((v) => v.lang === "en-GB") ?? voices.find((v) => v.lang.startsWith("en"));
    utterance.lang = "en-GH";
    if (voice) utterance.voice = voice;
    utterance.rate = 1;
    this.synth.speak(utterance);
  }

  stop(): void {
    this.synth?.cancel();
  }
}

/**
 * What to say aloud for a reply, or null to stay quiet.
 * English only; with balances hidden, a balance reply is replaced by a
 * pointer to the screen.
 */
export function spokenReply(message: AssistantMessage, options: { language: Language; hideBalances: boolean }): string | null {
  if (options.language !== "en") return null;
  if (message.kind === "balances" && options.hideBalances) return "Your balances are on the screen.";
  return sayMoney(assistantText(message, "en")).replace(/\s·\s/g, ", ");
}

/** "GH₵1,250.00" → "1,250 cedis", "GH₵0.50" → "50 pesewas", "GH₵12.05" → "12 cedis 5 pesewas". */
export function sayMoney(text: string): string {
  return text.replace(/GH₵([\d,]+)\.(\d{2})/g, (_, whole: string, fraction: string) => {
    const cedis = whole.replace(/,/g, "") === "0" ? "" : `${whole} ${whole === "1" ? "cedi" : "cedis"}`;
    const p = Number(fraction);
    const pesewas = p === 0 ? "" : `${p} ${p === 1 ? "pesewa" : "pesewas"}`;
    return [cedis, pesewas].filter(Boolean).join(" ") || "0 cedis";
  });
}

// ---- the user's choice (stored on this device) --------------------------------

const KEY = "voiceReplies";

/** Spoken replies are on unless the user muted them. */
export function repliesMuted(): boolean {
  return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "muted";
}

export function setRepliesMuted(muted: boolean): void {
  if (muted) localStorage.setItem(KEY, "muted");
  else localStorage.removeItem(KEY);
}
