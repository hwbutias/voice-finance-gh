/**
 * Twi speech to text with Khaya AI (GhanaNLP), decision 3.
 *
 * Built from Khaya's own reference (docs.khaya.ai, read 18 Dec 2026):
 * - POST https://api.khaya.ai/asr/v1/transcribe?language=twi
 * - Authorization: Bearer <key>; the raw audio is the body, with a matching Content-Type
 *   (MP3, WAV, FLAC, OGG or M4A; at most 25 MB). 16 kHz mono WAV is recommended.
 * - 200 → { "text": "..." }. Errors → { "detail": { "error": CODE, ... } } or { "detail": CODE }.
 * - Billing: 5 credits per second, estimated from the upload size (32,000 bytes ≈ 1 s).
 *   An empty transcript is refunded.
 *
 * The key stays on our server (Khaya: "Never put them in browser code, mobile apps").
 * Audio and text are never logged here. Khaya does not train on API data and deletes it
 * within 30 days (Khaya terms §6.8).
 */

export const KHAYA_ASR_URL = "https://api.khaya.ai/asr/v1";

/** Languages the app asks for: Asante Twi and English (Khaya codes). */
export type SpeechLanguage = "twi" | "eng";

export type TranscribeError =
  /** No speech in the audio, or audio Khaya couldn't decode. */
  | "bad_audio"
  /** Too many requests a minute (Khaya 429). */
  | "rate_limited"
  /** Our Khaya plan has run out of credits (Khaya 402). */
  | "no_credit"
  /** Our key was refused or paused (Khaya 401/403): an operator must fix it. */
  | "rejected"
  /** Khaya is down, slow or unreachable. */
  | "unavailable";

export type Transcription = { ok: true; text: string } | { ok: false; error: TranscribeError; code: string | null };

export interface Transcriber {
  transcribe(audio: Uint8Array, contentType: string, language: SpeechLanguage): Promise<Transcription>;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** The error code Khaya sent, in either of its two shapes. */
function codeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (typeof detail === "object" && detail !== null) {
    const error = (detail as { error?: unknown }).error;
    return typeof error === "string" ? error : null;
  }
  return null;
}

function errorFor(status: number): TranscribeError {
  if (status === 429) return "rate_limited";
  if (status === 402) return "no_credit";
  if (status === 401 || status === 403) return "rejected";
  if (status === 400 || status === 413 || status === 415 || status === 422) return "bad_audio";
  return "unavailable";
}

export function khayaTranscriber(options: { apiKey: string; fetch?: Fetch; baseUrl?: string; timeoutMs?: number; log?: (line: string) => void }): Transcriber {
  const send: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl ?? KHAYA_ASR_URL;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const log = options.log ?? ((line: string) => console.error(line));
  return {
    async transcribe(audio, contentType, language) {
      let res: Response;
      try {
        res = await send(`${baseUrl}/transcribe?language=${language}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": contentType },
          body: new Blob([new Uint8Array(audio)], { type: contentType }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { ok: false, error: "unavailable", code: null };
      }
      const body = (await res.json().catch(() => null)) as unknown;
      if (res.ok) {
        const text = typeof body === "object" && body !== null ? (body as { text?: unknown }).text : undefined;
        return typeof text === "string" ? { ok: true, text: text.trim() } : { ok: false, error: "unavailable", code: null };
      }
      const code = codeOf(body);
      const error = errorFor(res.status);
      // Operators need to know about these; the audio and text are never logged.
      if (error === "rejected" || error === "no_credit") log(`Khaya speech: ${res.status} ${code ?? ""}`.trim());
      return { ok: false, error, code };
    },
  };
}

/**
 * Khaya only when KHAYA_API_KEY is set; otherwise Twi speech stays off.
 * KHAYA_ASR_URL points at a stand-in for local tests only (the browser tests use one).
 */
export function khayaFromEnv(env: NodeJS.ProcessEnv): Transcriber | null {
  const apiKey = env.KHAYA_API_KEY?.trim();
  const baseUrl = env.KHAYA_ASR_URL?.trim();
  return apiKey ? khayaTranscriber({ apiKey, ...(baseUrl ? { baseUrl } : {}) }) : null;
}

// ---- Text to speech (Khaya TTS) ------------------------------------------------------
//
// From Khaya's reference (docs.khaya.ai/tts/overview, read 18 Dec 2026):
// - POST https://api.khaya.ai/tts/v1/synthesize, JSON {text, language, speaker_id, format}
// - speakers: male_low (default), male_high, female; formats: wav, mp3, ogg
// - 200 → the audio itself; 1 credit per character; text up to 50,000 characters.

export const KHAYA_TTS_URL = "https://api.khaya.ai/tts/v1";

export type Synthesis = { ok: true; audio: Uint8Array; contentType: string } | { ok: false; error: TranscribeError; code: string | null };

export interface Synthesizer {
  /** The languages this voice reads; Twi only when not given. */
  readonly speaks?: readonly SpeechLanguage[];
  synthesize(text: string, language: SpeechLanguage): Promise<Synthesis>;
}

export function khayaSynthesizer(options: { apiKey: string; fetch?: Fetch; baseUrl?: string; timeoutMs?: number; speaker?: "female" | "male_low" | "male_high"; log?: (line: string) => void }): Synthesizer {
  const send: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl ?? KHAYA_TTS_URL;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const log = options.log ?? ((line: string) => console.error(line));
  return {
    // Twi only: English replies use Abena's Ghanaian English voice or the phone's own.
    speaks: ["twi"],
    async synthesize(text, language) {
      let res: Response;
      try {
        res = await send(`${baseUrl}/synthesize`, {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
          // MP3: small, so it suits phones on low data.
          body: JSON.stringify({ text, language, speaker_id: options.speaker ?? "female", format: "mp3" }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { ok: false, error: "unavailable", code: null };
      }
      if (res.ok) {
        const audio = new Uint8Array(await res.arrayBuffer());
        if (audio.length === 0) return { ok: false, error: "unavailable", code: null };
        return { ok: true, audio, contentType: audioType(res.headers.get("content-type")) };
      }
      const code = codeOf((await res.json().catch(() => null)) as unknown);
      const error = errorFor(res.status);
      if (error === "rejected" || error === "no_credit") log(`Khaya voice: ${res.status} ${code ?? ""}`.trim());
      return { ok: false, error, code };
    },
  };
}

/**
 * The standard name for the audio type. Khaya answers "audio/mp3", which isn't a registered type:
 * browsers and Android's WebView refuse to play a clip labelled that way ("no supported source"),
 * so Twi replies were silent. MP3 is "audio/mpeg".
 */
export function audioType(header: string | null): string {
  const t = (header ?? "").split(";")[0]!.trim().toLowerCase();
  if (t === "" || t === "audio/mp3" || t === "audio/x-mp3" || t === "audio/mpeg3" || t === "audio/x-mpeg" || t === "application/octet-stream") return "audio/mpeg";
  if (t === "audio/x-wav" || t === "audio/wave") return "audio/wav";
  return t;
}

/** Khaya's voice only when KHAYA_API_KEY is set. KHAYA_TTS_URL points at a stand-in for local tests only. */
export function khayaVoiceFromEnv(env: NodeJS.ProcessEnv): Synthesizer | null {
  const apiKey = env.KHAYA_API_KEY?.trim();
  const baseUrl = env.KHAYA_TTS_URL?.trim();
  return apiKey ? khayaSynthesizer({ apiKey, ...(baseUrl ? { baseUrl } : {}) }) : null;
}
