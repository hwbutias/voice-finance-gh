/**
 * Natural Ghanaian voices with Abena AI (Mobobi): Ghanaian-accent English and Twi (PRD LANG-02,
 * BILL-07 read-back, and the addendum's "evaluated multilingual speech services").
 *
 * Built from Abena's own reference (abena.mobobi.com/playground/sdk/docs, read 18 Dec 2026):
 * - POST https://abena.mobobi.com/playground/api/v1/tts/synthesize/
 *   JSON { text (≤ 500 characters), voice, speed (0.5–2.0, default 1.0) }
 * - Authorization: Bearer <key>. Each new generation carries a unique Idempotency-Key
 *   (1–128 letters, digits, dots, underscores, colons or hyphens).
 * - 200 → { status, voice, audio_base64 (a WAV file), duration_seconds, mime_type, quality }
 * - 429: wait for Retry-After. 402: not enough credit. 503 generation_failed: refunded.
 * - Prepaid credits per character: Lite 0.02, Medium 0.04, High 0.06.
 *
 * Voices chosen by the product owner (18 Dec 2026): Akua (female, Ghanaian English) and Abena
 * (female, Twi, the Medium voice Abena recommends).
 *
 * The key stays on our server. Only the sentence being spoken is sent; it is never logged here.
 * Off unless ABENA_API_KEY is set: then nothing is sent to Abena at all.
 */

import { randomUUID } from "node:crypto";
import type { SpeechLanguage, Synthesis, Synthesizer, TranscribeError } from "./khaya.js";

export const ABENA_API_URL = "https://abena.mobobi.com/playground/api/v1";
export const ABENA_MAX_CHARS = 500;
export const ABENA_VOICES: Record<SpeechLanguage, string> = { eng: "akua_eng", twi: "abena_twi_medium" };

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

function errorFor(status: number): TranscribeError {
  if (status === 429) return "rate_limited";
  if (status === 402) return "no_credit";
  if (status === 401 || status === 403) return "rejected";
  if (status === 400 || status === 413 || status === 422) return "bad_audio";
  return "unavailable";
}

function codeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const error = (body as { error?: unknown; detail?: unknown }).error ?? (body as { detail?: unknown }).detail;
  return typeof error === "string" ? error : null;
}

export function abenaSynthesizer(options: {
  apiKey: string;
  fetch?: Fetch;
  baseUrl?: string;
  timeoutMs?: number;
  voices?: Partial<Record<SpeechLanguage, string>>;
  newKey?: () => string;
  log?: (line: string) => void;
}): Synthesizer {
  const send: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl ?? ABENA_API_URL;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const voices = { ...ABENA_VOICES, ...options.voices };
  const newKey = options.newKey ?? randomUUID;
  const log = options.log ?? ((line: string) => console.error(line));
  return {
    speaks: ["eng", "twi"],
    async synthesize(text, language): Promise<Synthesis> {
      if (text.length === 0 || text.length > ABENA_MAX_CHARS) return { ok: false, error: "bad_audio", code: null };
      let res: Response;
      try {
        res = await send(`${baseUrl}/tts/synthesize/`, {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": newKey() },
          body: JSON.stringify({ text, voice: voices[language], speed: 1.0 }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { ok: false, error: "unavailable", code: null };
      }
      const body = (await res.json().catch(() => null)) as unknown;
      if (res.ok) {
        const b = (body ?? {}) as { audio_base64?: unknown; mime_type?: unknown };
        if (typeof b.audio_base64 !== "string" || b.audio_base64 === "") return { ok: false, error: "unavailable", code: null };
        const audio = new Uint8Array(Buffer.from(b.audio_base64, "base64"));
        if (audio.length === 0) return { ok: false, error: "unavailable", code: null };
        return { ok: true, audio, contentType: typeof b.mime_type === "string" && b.mime_type.startsWith("audio/") ? b.mime_type : "audio/wav" };
      }
      const code = codeOf(body);
      const error = errorFor(res.status);
      // Operators must top up or fix the key; the sentence itself is never logged.
      if (error === "rejected" || error === "no_credit") log(`Abena voice: ${res.status} ${code ?? ""}`.trim());
      return { ok: false, error, code };
    },
  };
}

/** Abena's voices only when ABENA_API_KEY is set. ABENA_API_URL points at a stand-in for local tests only. */
export function abenaVoiceFromEnv(env: NodeJS.ProcessEnv): Synthesizer | null {
  const apiKey = env.ABENA_API_KEY?.trim();
  const baseUrl = env.ABENA_API_URL?.trim();
  return apiKey ? abenaSynthesizer({ apiKey, ...(baseUrl ? { baseUrl } : {}) }) : null;
}

/**
 * Several voices in order of preference: each language goes to the first voice that speaks it,
 * and on to the next one if that voice fails (say Abena is out of credit and Khaya isn't).
 */
export function firstVoice(voices: (Synthesizer | null)[]): Synthesizer | null {
  const list = voices.filter((v): v is Synthesizer => v !== null);
  if (list.length === 0) return null;
  const twiOnly: readonly SpeechLanguage[] = ["twi"];
  const languagesOf = (v: Synthesizer): readonly SpeechLanguage[] => v.speaks ?? twiOnly;
  const speaks = [...new Set(list.flatMap(languagesOf))];
  return {
    speaks,
    async synthesize(text, language) {
      let last: Synthesis = { ok: false, error: "unavailable", code: null };
      for (const voice of list) {
        if (!languagesOf(voice).includes(language)) continue;
        last = await voice.synthesize(text, language);
        if (last.ok || last.error === "bad_audio") return last;
      }
      return last;
    },
  };
}
