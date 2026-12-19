/**
 * Spoken replies through our server: the phone sends the sentence to POST /api/speech/say and
 * plays the audio that comes back. The phone never holds a speech key.
 *
 * AppVoice is the one voice the app uses:
 * - English: Abena AI's Ghanaian English voice when the server has it on, otherwise (or if it
 *   fails) the phone's own voice.
 * - Twi: Abena's or Khaya's Twi voice when the server has one on, otherwise the phone's Twi voice
 *   if it has one. Twi is never read with an English voice.
 */

import type { Language } from "../i18n";
import { BrowserVoice, type SpeechOutput } from "./voice-out";

/**
 * Amounts as words the Twi voice can read: "GH₵1,250.00" → "sidi 1250", "GH₵12.05" →
 * "sidi 12 ne pesewa 5", "GH₵0.50" → "pesewa 50", "GH₵0.00" → "sidi 0". Draft wording, for native-speaker review.
 */
export function sayMoneyTw(text: string): string {
  return text
    .replace(/GH₵([\d,]+)\.(\d{2})/g, (_, whole: string, fraction: string) => {
      const cedis = whole.replace(/,/g, "");
      const p = Number(fraction);
      if (cedis === "0") return p === 0 ? "sidi 0" : `pesewa ${p}`;
      return p === 0 ? `sidi ${cedis}` : `sidi ${cedis} ne pesewa ${p}`;
    })
    .replace(/\s·\s/g, ", ");
}

/** Asks our server to say a sentence; null when it can't (then nothing is played). */
export type Say = (text: string, language: "twi" | "eng") => Promise<{ audio: string; type: string } | null>;
/** Plays one clip; the handle stops it. `onEnded` runs when the clip has played to the end. */
export type Play = (src: string, onEnded?: () => void) => { stop(): void };

export function serverSay(baseUrl = "/api", fetchFn: typeof fetch = (...a) => fetch(...a)): Say {
  return async (text, language) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const session = typeof localStorage === "undefined" ? null : localStorage.getItem("session");
    if (session) headers.Authorization = `Bearer ${session}`;
    try {
      const res = await fetchFn(`${baseUrl}/speech/say`, { method: "POST", headers, body: JSON.stringify({ text, language }) });
      if (!res.ok) return null;
      const body = (await res.json()) as { audio?: unknown; type?: unknown };
      return typeof body.audio === "string" && typeof body.type === "string" ? { audio: body.audio, type: body.type } : null;
    } catch {
      return null;
    }
  };
}

const playInBrowser: Play = (src, onEnded) => {
  const audio = new Audio(src);
  if (onEnded) audio.addEventListener("ended", onEnded, { once: true });
  // Browsers may refuse sound before the user has touched the page: then it's just not heard.
  void audio.play().catch(() => {});
  return { stop: () => audio.pause() };
};

const CACHE = 30;

/** One server voice (Twi by default). Kept under its first name; it also reads English. */
export class TwiVoice {
  /** Recent sentences already fetched, so replaying one costs nothing. */
  private readonly clips = new Map<string, string>();
  private playing: { stop(): void } | null = null;
  private latest = 0;

  constructor(
    private readonly say: Say = serverSay(),
    private readonly play: Play = playInBrowser,
    private readonly language: "twi" | "eng" = "twi",
  ) {}

  /**
   * Say `text`. Stops anything already playing; a newer sentence wins over an older one still
   * loading. `onFail` runs when the server couldn't say it (and nothing newer was asked).
   */
  speak(text: string, onFail?: () => void, onEnd?: () => void): void {
    this.stop();
    const id = ++this.latest;
    const words = (this.language === "twi" ? sayMoneyTw(text) : text).slice(0, 400);
    const ended = onEnd ? () => id === this.latest && onEnd() : undefined;
    const cached = this.clips.get(words);
    if (cached) return void (this.playing = this.play(cached, ended));
    void this.say(words, this.language).then((clip) => {
      if (!clip) {
        if (id === this.latest) onFail?.();
        return;
      }
      const src = `data:${clip.type};base64,${clip.audio}`;
      if (this.clips.size >= CACHE) this.clips.delete(this.clips.keys().next().value!);
      this.clips.set(words, src);
      if (id === this.latest) this.playing = this.play(src, ended);
    });
  }

  stop(): void {
    this.latest++;
    this.playing?.stop();
    this.playing = null;
  }
}

export class AppVoice implements SpeechOutput {
  /** True when the server has a Twi voice on (GET /speech/status twiVoice). */
  twiOn = false;
  /** True when the server has Abena's Ghanaian English voice on (GET /speech/status englishVoice). */
  englishOn = false;

  constructor(
    private readonly browser: BrowserVoice = new BrowserVoice(),
    private readonly twi: TwiVoice = new TwiVoice(),
    private readonly english: TwiVoice = new TwiVoice(serverSay(), playInBrowser, "eng"),
  ) {}

  get available(): boolean {
    return this.browser.available || this.twiOn || this.englishOn;
  }

  /** English replies: the Ghanaian English voice when on, else (or if it fails) the phone's. */
  speak(text: string, onEnd?: () => void): void {
    this.twi.stop();
    this.browser.stop();
    if (this.englishOn) return this.english.speak(text, () => this.browser.speak(text, onEnd), onEnd);
    this.english.stop();
    this.browser.speak(text, onEnd);
  }

  canSpeak(language: Language): boolean {
    return (language === "tw" && this.twiOn) || (language === "en" && this.englishOn) || this.browser.canSpeak(language);
  }

  speakIn(text: string, language: Language, onEnd?: () => void): boolean {
    if (language === "tw" && this.twiOn) {
      this.browser.stop();
      this.english.stop();
      this.twi.speak(text, undefined, onEnd);
      return true;
    }
    if (language === "en" && this.englishOn) {
      this.speak(text, onEnd);
      return true;
    }
    this.twi.stop();
    this.english.stop();
    return this.browser.speakIn(text, language, onEnd);
  }

  stop(): void {
    this.browser.stop();
    this.twi.stop();
    this.english.stop();
  }
}
