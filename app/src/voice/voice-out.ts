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
  /** `onEnd` runs once when the sentence has been said (not when stopped): the chat listens again then. */
  speak(text: string, onEnd?: () => void): void;
  /** Whether this voice can speak the language (Twi: Khaya's voice, or a Twi voice on the phone). */
  canSpeak?(language: Language): boolean;
  /** Say `text` in `language`; false (and silent) without a voice for it. */
  speakIn?(text: string, language: Language, onEnd?: () => void): boolean;
  /** Stop talking now (before listening, so the microphone doesn't hear us). */
  stop(): void;
}

type Synth = {
  speak(u: unknown): void;
  cancel(): void;
  getVoices(): Array<{ lang: string; name: string }>;
};
type Utterance = { lang: string; voice: unknown; rate: number; onend: (() => void) | null };
type UtteranceCtor = new (text: string) => Utterance;

/**
 * Calls `onEnd` once: when the voice says it finished, or after a time long enough for the
 * sentence (some phones never report the end). Never after `stopped()` turns true.
 */
export function endOnce(text: string, onEnd: (() => void) | undefined, stopped: () => boolean, utterance?: Utterance): void {
  if (!onEnd) return;
  let done = false;
  const finish = () => {
    if (done || stopped()) return;
    done = true;
    onEnd();
  };
  if (utterance) utterance.onend = finish;
  setTimeout(finish, Math.max(3000, text.length * 85 + 1500));
}

export class BrowserVoice implements SpeechOutput {
  private readonly synth: Synth | null;
  private readonly Utterance: UtteranceCtor | null;
  /** Bumped by every new sentence and by stop(): an old sentence's end is ignored. */
  private turn = 0;

  constructor() {
    const w = typeof window === "undefined" ? undefined : (window as unknown as { speechSynthesis?: Synth; SpeechSynthesisUtterance?: UtteranceCtor });
    this.synth = w?.speechSynthesis ?? null;
    this.Utterance = w?.SpeechSynthesisUtterance ?? null;
  }

  get available(): boolean {
    return this.synth !== null && this.Utterance !== null;
  }

  speak(text: string, onEnd?: () => void): void {
    if (!this.synth || !this.Utterance) return;
    this.synth.cancel();
    const turn = ++this.turn;
    const utterance = new this.Utterance(text);
    endOnce(text, onEnd, () => turn !== this.turn, utterance);
    // The most natural English voice on this device (see pickVoice). Its own language tag is used,
    // never a forced "en-GH": with no Ghanaian voice installed, that tag made some browsers fall
    // back to an unrelated voice.
    const voice = pickVoice(this.synth.getVoices(), "en");
    utterance.lang = voice?.lang ?? "en-GB";
    if (voice) utterance.voice = voice;
    utterance.rate = 0.95;
    this.synth.speak(utterance);
  }

  stop(): void {
    this.turn++;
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
  speakIn(text: string, language: Language, onEnd?: () => void): boolean {
    if (!this.synth || !this.Utterance) return false;
    const voice = pickVoice(this.synth.getVoices(), language);
    if (!voice) return false;
    this.synth.cancel();
    const turn = ++this.turn;
    const utterance = new this.Utterance(text);
    endOnce(text, onEnd, () => turn !== this.turn, utterance);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = 0.9;
    this.synth.speak(utterance);
    return true;
  }
}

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

/**
 * The best built-in voice for a language, or null. Twi: an Akan or Twi voice ("ak", "tw"),
 * never an English one. English: the most natural-sounding one, by name (neural and online
 * voices first, then well-known clear ones), then Ghanaian, British, American, then any English.
 * Novelty voices (macOS "Bubbles", "Zarvox"…) are never picked.
 */
export function pickVoice<V extends { lang: string; name?: string }>(voices: readonly V[], language: Language): V | null {
  const lang = (v: V) => v.lang.toLowerCase().replace("_", "-");
  if (language === "tw") return voices.find((v) => /^(ak|tw)(-|$)/.test(lang(v))) ?? null;
  const english = voices.filter((v) => lang(v).startsWith("en") && !NOVELTY.test(v.name ?? ""));
  if (!english.length) return null;
  const score = (v: V) => {
    const name = v.name ?? "";
    const l = lang(v);
    let s = 0;
    if (/natural|neural|online|premium|enhanced/i.test(name)) s += 40;
    if (/google (uk|us) english/i.test(name)) s += 30;
    if (/samantha|daniel|serena|karen|moira|aria|jenny|sonia|libby|ryan|guy|emma|brian/i.test(name)) s += 20;
    if (l === "en-gh") s += 12;
    else if (l === "en-gb") s += 10;
    else if (l === "en-us") s += 8;
    else if (/^en-(au|ie|za|ng|ke|ca|nz)$/.test(l)) s += 5;
    return s;
  };
  return english.reduce((best, v) => (score(v) > score(best) ? v : best));
}

const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i;

/**
 * What to say aloud for a reply, or null to stay quiet.
 * English always; Twi only when there's a Twi voice (`twi`). With balances hidden, a balance
 * reply is replaced by a pointer to the screen. Twi amounts are turned into words by the voice.
 */
export function spokenReply(message: AssistantMessage, options: { language: Language; hideBalances: boolean; twi?: boolean; n?: number | undefined }): string | null {
  if (options.language === "tw") {
    if (!options.twi) return null;
    if ((message.kind === "balances" || message.kind === "insight_answer") && options.hideBalances) return "Wo sika wɔ screen no so.";
    return speakable(assistantText(message, "tw"));
  }
  if (message.kind === "balances" && options.hideBalances) return "Your balances are on the screen.";
  if (message.kind === "insight_answer" && options.hideBalances) return "The answer is on the screen.";
  return speakable(sayMoney(assistantText(message, "en", options.n)).replace(/\s·\s/g, ", "));
}

/**
 * Written text made right for a voice: "*170#" → "star 1 7 0 hash" (not "asterisk… number sign"),
 * phone numbers digit by digit in their three groups (not "four hundred"), no quotation marks.
 */
export function speakable(text: string): string {
  const digits = (d: string) => [...d].join(" ");
  return text
    .replace(/\*(\d+)#/g, (_, d: string) => `star ${digits(d)} hash`)
    .replace(/(?<!\d)(0\d{2}) ?(\d{3}) ?(\d{4})(?!\d)/g, (_, a: string, b: string, c: string) => `${digits(a)}, ${digits(b)}, ${digits(c)}`)
    .replace(/[“”"]/g, "");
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
    voice.speak(speakable(sayMoney(text).replace(/\s·\s/g, ", ")));
    return true;
  }
  return voice.speakIn?.(text, language) ?? false;
}

/** "GH₵1,250.00" → "1,250 cedis", "GH₵0.50" → "50 pesewas", "GH₵12.05" → "12 cedis 5 pesewas". */
export function sayMoney(text: string): string {
  return amountsIn(text, (cedis, pesewas) => {
    const c = cedis === "0" ? "" : `${cedis} Ghana ${cedis === "1" ? "cedi" : "cedis"}`;
    const p = pesewas === 0 ? "" : `${pesewas} ${pesewas === 1 ? "pesewa" : "pesewas"}`;
    return [c, p].filter(Boolean).join(" ") || "0 Ghana cedis";
  });
}

/**
 * Every way an amount gets written, by us or by MTN's screens: "GH₵200.00", "GHS 200.00",
 * "GHS200", "GHC 5", "GH¢5.50", "Ghc5", "₵20", "200.00 GHS", "200 cedis". Each is passed to
 * `say` as whole cedis (with thousands commas kept, so a voice reads "1,250" as a number)
 * and pesewas, so it can be read the right way round: the number first, then the currency.
 */
export function amountsIn(text: string, say: (cedis: string, pesewas: number) => string): string {
  const one = (whole: string, fraction: string | undefined) => {
    const digits = whole.replace(/,/g, "");
    const cedis = Number(digits).toLocaleString("en-US");
    return say(digits === "0" ? "0" : cedis, fraction ? Number(fraction.padEnd(2, "0").slice(0, 2)) : 0);
  };
  return text
    .replace(/(?:GH₵|GH¢|GHS|GHC|Ghc|Ghs|₵|¢)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?!\d)/g, (_, w: string, f?: string) => one(w, f))
    .replace(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(?:GHS|GHC|GH₵|cedis|cedi)\b/gi, (_, w: string, f?: string) => one(w, f));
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
