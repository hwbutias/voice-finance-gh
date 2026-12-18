/**
 * Real microphone input (speech to text), behind a small interface so the
 * service can be swapped (PRD: "evaluated multilingual speech services";
 * Twi needs a specialised one, not chosen yet).
 *
 * BrowserSpeech uses the browser's built-in recognition (Web Speech API):
 * free, English only here. In Chrome the audio is sent to Google to be turned
 * into text, which is why the app asks for consent first. We never receive or
 * keep the audio, only the text.
 *
 * ServerSpeech (server-speech.ts) is the Twi option (decision 3: Khaya AI): the
 * recording goes through our server to Khaya, and only the text comes back.
 */

/** busy: too many voice requests just now; service: the Twi speech service isn't working. */
export type HeardError = "not_allowed" | "no_speech" | "unsupported" | "failed" | "aborted" | "busy" | "service";
export type Heard = { ok: true; text: string; confidence: number | null } | { ok: false; error: HeardError };

export interface SpeechInput {
  /** False when this browser has no speech recognition. */
  readonly available: boolean;
  /** Set when this input listens in Twi (Khaya); absent for the browser's English recognition. */
  readonly language?: "twi" | "eng";
  /** Listen for one request. onPartial receives the words so far. */
  listen(onPartial: (text: string) => void): Promise<Heard>;
  /** Stop listening now (cancel, or authentication starting). */
  stop(): void;
}

/** Below this, ask the user to say it again (when the browser reports a confidence at all). */
export const MIN_CONFIDENCE = 0.5;

// Minimal typing for the Web Speech API (not in TypeScript's DOM types everywhere).
type Alternative = { transcript: string; confidence: number };
type ResultList = ArrayLike<ArrayLike<Alternative> & { isFinal: boolean }>;
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class BrowserSpeech implements SpeechInput {
  private current: Recognition | null = null;
  private readonly Ctor = recognitionConstructor();

  /** @param lang Ghanaian English first; browsers that lack it fall back to their default English. */
  constructor(private readonly lang = "en-GH") {}

  get available(): boolean {
    return this.Ctor !== null;
  }

  listen(onPartial: (text: string) => void): Promise<Heard> {
    if (!this.Ctor) return Promise.resolve({ ok: false, error: "unsupported" });
    this.stop();
    const recognition = new this.Ctor();
    recognition.lang = this.lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    this.current = recognition;

    return new Promise<Heard>((resolve) => {
      let text = "";
      let confidence: number | null = null;
      let failure: HeardError | null = null;
      recognition.onresult = (e) => {
        text = Array.from(e.results, (r) => r[0]?.transcript ?? "").join("").trim();
        const last = e.results[e.results.length - 1];
        if (last?.isFinal) {
          const c = last[0]?.confidence;
          // Some browsers report 0 when they have no estimate: treat as unknown.
          confidence = typeof c === "number" && c > 0 ? c : null;
        }
        onPartial(text);
      };
      recognition.onerror = (e) => {
        failure = e.error === "not-allowed" || e.error === "service-not-allowed" ? "not_allowed" : e.error === "no-speech" ? "no_speech" : e.error === "aborted" ? "aborted" : "failed";
      };
      recognition.onend = () => {
        if (this.current === recognition) this.current = null;
        if (failure) resolve({ ok: false, error: failure });
        else if (text === "") resolve({ ok: false, error: "no_speech" });
        else resolve({ ok: true, text, confidence });
      };
      try {
        recognition.start();
      } catch {
        resolve({ ok: false, error: "failed" });
      }
    });
  }

  stop(): void {
    const r = this.current;
    this.current = null;
    r?.abort();
  }
}

// ---- consent (PRD §32.2: informed consent, revocable) ------------------------
// Stored on this device for the prototype. A real app records it in the
// server's consent history (consent_records) so it can be audited and revoked.

const CONSENT_KEY = "voiceConsent";

export function hasVoiceConsent(): boolean {
  return typeof localStorage !== "undefined" && localStorage.getItem(CONSENT_KEY) !== null;
}

export function giveVoiceConsent(now = new Date()): void {
  localStorage.setItem(CONSENT_KEY, now.toISOString());
}

export function withdrawVoiceConsent(): void {
  localStorage.removeItem(CONSENT_KEY);
}
