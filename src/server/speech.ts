/**
 * Speech through our server (decision 3: Khaya AI for Twi; Abena AI's Ghanaian English and
 * Twi voices when ABENA_API_KEY is set).
 *
 *   GET  /speech/status                    → { twi, twiVoice, englishVoice }   (no sign-in needed)
 *   POST /speech/transcribe?language=twi   raw audio (e.g. audio/wav) → { text }   (signed in)
 *   POST /speech/say  { text, language }   → { audio (base64), type }   (see below)
 *
 * The phone never holds a Khaya key. Recordings, transcripts and spoken text are not stored or
 * logged. Each user is limited to a few requests a minute, so one phone can't spend the plan's
 * credits.
 *
 * /speech/say also works before sign-in, because onboarding reads its steps aloud to people
 * who can't read them. Those requests share one small allowance a minute. Sentences said
 * recently are kept in memory and not paid for twice.
 */

import type { SpeechLanguage, Synthesis, Synthesizer, Transcriber } from "../speech/khaya.js";
import { json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

/** The audio types Khaya accepts (MP3, WAV, FLAC, OGG, M4A). */
const AUDIO_TYPES = ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/flac", "audio/ogg", "audio/mp4", "audio/x-m4a"];
const LANGUAGES: readonly SpeechLanguage[] = ["twi", "eng"];
export const SPEECH_PER_MINUTE = 10;
export const SAY_PER_MINUTE = 20;
/** For everyone not signed in, together (onboarding). */
export const SAY_ANONYMOUS_PER_MINUTE = 20;
export const SAY_MAX_CHARS = 400;
const CACHE_SIZE = 200;

/** A per-key limit of `max` requests in any minute. */
function perMinute(now: () => Date, max: number) {
  const recent = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now().getTime();
    const times = (recent.get(key) ?? []).filter((s) => t - s < 60_000);
    const ok = times.length < max;
    recent.set(key, ok ? [...times, t] : times);
    return ok;
  };
}

export function createSpeechApi(deps: { authenticate: Authenticate; transcriber: Transcriber | null; synthesizer?: Synthesizer | null; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const synthesizer = deps.synthesizer ?? null;
  const allowListen = perMinute(now, SPEECH_PER_MINUTE);
  const allowSay = perMinute(now, SAY_PER_MINUTE);
  const allowAnonymousSay = perMinute(now, SAY_ANONYMOUS_PER_MINUTE);
  /** Recently said sentences (oldest first), so repeats cost nothing. */
  const said = new Map<string, Extract<Synthesis, { ok: true }>>();
  const auth = signedIn(deps.authenticate);
  const speaks = (language: SpeechLanguage) => synthesizer !== null && (synthesizer.speaks ?? ["twi"]).includes(language);
  return new Router()
    .add("GET", "/speech/status", async () => json(200, { twi: deps.transcriber !== null, twiVoice: speaks("twi"), englishVoice: speaks("eng") }))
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
        if (!allowListen(userId)) return problem(429, "too_many_requests", "Too many voice requests. Wait a minute, or type instead.");
        const heard = await transcriber.transcribe(request.body, type, language);
        // Whether speech arrived and how it went, never the words (privacy).
        console.log(
          `Speech (${language}): ${Math.round(request.body.length / 1024)} KB, ${heard.ok ? `${heard.text ? heard.text.split(/\s+/).length : 0} word(s)` : `error ${heard.error}`}`,
        );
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
    .add("POST", "/speech/say", async (request) => {
      const body = (request.body ?? {}) as { text?: unknown; language?: unknown };
      const text = typeof body.text === "string" ? body.text.trim() : "";
      const language = body.language as SpeechLanguage;
      if (!LANGUAGES.includes(language)) return problem(400, "invalid_language", "Choose language twi or eng.");
      if (!synthesizer || !speaks(language)) return problem(503, "voice_not_configured", "This voice isn't switched on for this server.");
      if (text === "" || text.length > SAY_MAX_CHARS) return problem(400, "invalid_text", `Send between 1 and ${SAY_MAX_CHARS} characters.`);
      const key = `${language}:${text}`;
      let audio = said.get(key);
      if (!audio) {
        const userId = deps.authenticate(request);
        const allowed = userId ? allowSay(userId) : allowAnonymousSay("anonymous");
        if (!allowed) return problem(429, "too_many_requests", "Too many spoken replies just now. They'll be shown on screen.");
        const result = await synthesizer.synthesize(text, language);
        if (!result.ok)
          return result.error === "rate_limited"
            ? problem(429, "too_many_requests", "The voice service is busy. Replies will be shown on screen.")
            : problem(503, "voice_unavailable", "The Twi voice isn't working right now. Replies will be shown on screen.");
        audio = result;
        if (said.size >= CACHE_SIZE) said.delete(said.keys().next().value!);
      } else {
        said.delete(key); // most recent last
      }
      said.set(key, audio);
      return json(200, { audio: Buffer.from(audio.audio).toString("base64"), type: audio.contentType });
    })
    .handler();
}
