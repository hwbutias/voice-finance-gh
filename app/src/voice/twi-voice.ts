/**
 * Spoken Twi (decision 3: Khaya AI's voice), through our server: the phone sends the sentence to
 * POST /api/speech/say and plays the audio that comes back. The phone never holds a Khaya key.
 *
 * AppVoice is the one voice the app uses: English with the phone's own voice (free), Twi with
 * Khaya's voice when the server has it switched on, otherwise the phone's Twi voice if it has
 * one. Twi is never read with an English voice.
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
export type Say = (text: string, language: "twi") => Promise<{ audio: string; type: string } | null>;
/** Plays one clip; the handle stops it. */
export type Play = (src: string) => { stop(): void };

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

const playInBrowser: Play = (src) => {
  const audio = new Audio(src);
  // Browsers may refuse sound before the user has touched the page: then it's just not heard.
  void audio.play().catch(() => {});
  return { stop: () => audio.pause() };
};

const CACHE = 30;

export class TwiVoice {
  /** Recent sentences already fetched, so replaying one costs nothing. */
  private readonly clips = new Map<string, string>();
  private playing: { stop(): void } | null = null;
  private latest = 0;

  constructor(
    private readonly say: Say = serverSay(),
    private readonly play: Play = playInBrowser,
  ) {}

  /** Say `text` (Twi). Stops anything already playing; a newer sentence wins over an older one still loading. */
  speak(text: string): void {
    this.stop();
    const id = ++this.latest;
    const words = sayMoneyTw(text).slice(0, 400);
    const cached = this.clips.get(words);
    if (cached) return void (this.playing = this.play(cached));
    void this.say(words, "twi").then((clip) => {
      if (!clip) return;
      const src = `data:${clip.type};base64,${clip.audio}`;
      if (this.clips.size >= CACHE) this.clips.delete(this.clips.keys().next().value!);
      this.clips.set(words, src);
      if (id === this.latest) this.playing = this.play(src);
    });
  }

  stop(): void {
    this.latest++;
    this.playing?.stop();
    this.playing = null;
  }
}

export class AppVoice implements SpeechOutput {
  /** True when the server says Khaya's Twi voice is on (GET /speech/status). */
  twiOn = false;

  constructor(
    private readonly browser: BrowserVoice = new BrowserVoice(),
    private readonly twi: TwiVoice = new TwiVoice(),
  ) {}

  get available(): boolean {
    return this.browser.available || this.twiOn;
  }

  /** English replies, with the phone's voice. */
  speak(text: string): void {
    this.twi.stop();
    this.browser.speak(text);
  }

  canSpeak(language: Language): boolean {
    return (language === "tw" && this.twiOn) || this.browser.canSpeak(language);
  }

  speakIn(text: string, language: Language): boolean {
    if (language === "tw" && this.twiOn) {
      this.browser.stop();
      this.twi.speak(text);
      return true;
    }
    this.twi.stop();
    return this.browser.speakIn(text, language);
  }

  stop(): void {
    this.browser.stop();
    this.twi.stop();
  }
}
