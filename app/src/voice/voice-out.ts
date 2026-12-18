/**
 * Spoken replies (PRD LANG-03: voice responses), behind a small interface so
 * the voice service can be swapped (Twi voices need a specialised service).
 *
 * BrowserVoice uses the browser's built-in voices (speechSynthesis): free.
 * Most phones have no Twi voice, and reading Twi with an English voice would be
 * wrong. Twi is spoken with Khaya AI's voice when the server has it switched on
 * (AppVoice in twi-voice.ts); otherwise in Twi the reply is shown, not spoken.
 *
 * Discreet audio (PRD: crowded markets): replies can be muted, and when the
 * user has hidden their balances, balances are never read aloud.
 */

import { assistantText, type Language } from "../i18n";
import type { AssistantMessage } from "./session";

export interface SpeechOutput {
  readonly available: boolean;
  speak(text: string): void;
  /** Whether this voice can speak the language (Twi: Khaya's voice, or a Twi voice on the phone). */
  canSpeak?(language: Language): boolean;
  /** Say `text` in `language`; false (and silent) without a voice for it. */
  speakIn?(text: string, language: Language): boolean;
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

  /** Whether this phone has a voice for the language (Twi needs an Akan voice, which most phones lack). */
  canSpeak(language: Language): boolean {
    return this.synth !== null && this.Utterance !== null && pickVoice(this.synth.getVoices(), language) !== null;
  }

  /**
   * Say `text` in `language` with a matching voice; false (and silent) if there isn't one,
   * so Twi is never read with an English voice. Slower than replies: it's for learning a screen.
   */
  speakIn(text: string, language: Language): boolean {
    if (!this.synth || !this.Utterance) return false;
    const voice = pickVoice(this.synth.getVoices(), language);
    if (!voice) return false;
    this.synth.cancel();
    const utterance = new this.Utterance(text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = 0.9;
    this.synth.speak(utterance);
    return true;
  }
}

/**
 * The best built-in voice for a language, or null. English: Ghanaian, then British, then
 * any English. Twi: an Akan or Twi voice ("ak", "tw"), never an English one.
 */
/**
 * Browsers load their voices a moment after the page opens (Chrome starts with none): call
 * `listener` when the list changes, so "no voice for this language" can be checked again.
 */
export function onVoicesChanged(listener: () => void): () => void {
  const synth = typeof window === "undefined" ? undefined : (window as unknown as { speechSynthesis?: EventTarget }).speechSynthesis;
  if (!synth?.addEventListener) return () => {};
  synth.addEventListener("voiceschanged", listener);
  return () => synth.removeEventListener("voiceschanged", listener);
}

export function pickVoice<V extends { lang: string }>(voices: readonly V[], language: Language): V | null {
  const lang = (v: V) => v.lang.toLowerCase().replace("_", "-");
  if (language === "tw") return voices.find((v) => /^(ak|tw)(-|$)/.test(lang(v))) ?? null;
  return voices.find((v) => lang(v) === "en-gh") ?? voices.find((v) => lang(v) === "en-gb") ?? voices.find((v) => lang(v).startsWith("en")) ?? null;
}

/**
 * What to say aloud for a reply, or null to stay quiet.
 * English always; Twi only when there's a Twi voice (`twi`). With balances hidden, a balance
 * reply is replaced by a pointer to the screen. Twi amounts are turned into words by the voice.
 */
export function spokenReply(message: AssistantMessage, options: { language: Language; hideBalances: boolean; twi?: boolean }): string | null {
  if (options.language === "tw") {
    if (!options.twi) return null;
    if (message.kind === "balances" && options.hideBalances) return "Wo sika wɔ screen no so.";
    return assistantText(message, "tw");
  }
  if (message.kind === "balances" && options.hideBalances) return "Your balances are on the screen.";
  return sayMoney(assistantText(message, "en")).replace(/\s·\s/g, ", ");
}

/**
 * Whether a screen can read its answers aloud in the app's language: English with the phone's
 * voice; Twi only with a Twi voice (Khaya's, or the phone's own). Never Twi with an English voice.
 */
export function canSayIn(voice: SpeechOutput, language: Language): boolean {
  return language === "en" ? voice.available : voice.canSpeak?.(language) === true;
}

/**
 * Read a screen's answer aloud (Insights, Business, Agent): amounts become words ("GH₵12.05" →
 * "12 cedis 5 pesewas" in English; the Twi voice does its own). Quiet when replies are muted or
 * there's no voice for the language; returns whether it spoke.
 */
export function sayIn(voice: SpeechOutput, text: string, language: Language): boolean {
  if (repliesMuted() || !canSayIn(voice, language)) return false;
  if (language === "en") {
    voice.speak(sayMoney(text).replace(/\s·\s/g, ", "));
    return true;
  }
  return voice.speakIn?.(text, language) ?? false;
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
