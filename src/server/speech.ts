/**
 * Speech to text through our server (decision 3: Khaya AI for Twi).
 *
 *   GET  /speech/status                    → { twi: boolean }
 *   POST /speech/transcribe?language=twi   (raw audio body, e.g. audio/wav) → { text }
 *
 * The phone sends the recording here, we pass it to Khaya and return only the text.
 * The key never reaches the phone. Recordings and transcripts are not stored or logged.
 * Each user is limited to a few requests a minute, so one phone can't spend the plan's credits.
 */

import type { SpeechLanguage, Transcriber } from "../speech/khaya.js";
import { json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

/** The audio types Khaya accepts (MP3, WAV, FLAC, OGG, M4A). */
const AUDIO_TYPES = ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/flac", "audio/ogg", "audio/mp4", "audio/x-m4a"];
const LANGUAGES: readonly SpeechLanguage[] = ["twi", "eng"];
export const SPEECH_PER_MINUTE = 10;

export function createSpeechApi(deps: { authenticate: Authenticate; transcriber: Transcriber | null; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const recent = new Map<string, number[]>();
  const allow = (userId: string): boolean => {
    const t = now().getTime();
    const times = (recent.get(userId) ?? []).filter((s) => t - s < 60_000);
    if (times.length >= SPEECH_PER_MINUTE) {
      recent.set(userId, times);
      return false;
    }
    recent.set(userId, [...times, t]);
    return true;
  };
  const auth = signedIn(deps.authenticate);
  return new Router()
    .add("GET", "/speech/status", auth(async () => json(200, { twi: deps.transcriber !== null })))
    .add(
      "POST",
      "/speech/transcribe",
      auth(async (request, _params, userId) => {
        const transcriber = deps.transcriber;
        if (!transcriber) return problem(503, "speech_not_configured", "Twi speech isn't switched on for this server.");
        const language = request.query.language as SpeechLanguage | undefined;
        if (!language || !LANGUAGES.includes(language)) return problem(400, "invalid_language", "Choose language=twi or language=eng.");
        const type = (request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
        if (!AUDIO_TYPES.includes(type) || !(request.body instanceof Uint8Array)) return problem(415, "unsupported_audio", "Send a WAV, MP3, FLAC, OGG or M4A recording.");
        if (request.body.length === 0) return problem(422, "no_speech", "The recording was empty.");
        if (!allow(userId)) return problem(429, "too_many_requests", "Too many voice requests. Wait a minute, or type instead.");
        const heard = await transcriber.transcribe(request.body, type, language);
        if (heard.ok) return heard.text ? json(200, { text: heard.text }) : problem(422, "no_speech", "No speech was heard.");
        switch (heard.error) {
          case "bad_audio":
            return problem(422, "no_speech", "The recording couldn't be understood.");
          case "rate_limited":
            return problem(429, "too_many_requests", "The speech service is busy. Try again in a moment, or type instead.");
          default:
            // Our key, our credit or Khaya itself: nothing the user can fix.
            return problem(503, "speech_unavailable", "Twi speech isn't working right now. Please type your request.");
        }
      }),
    )
    .handler();
}
