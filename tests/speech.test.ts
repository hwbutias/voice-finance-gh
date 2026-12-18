/**
 * Twi speech (decision 3): the Khaya AI transcriber, built from Khaya's reference, and our
 * /speech endpoints that keep the key on the server. Khaya itself is a stand-in here.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serve, type ApiRequest } from "../src/server/http.js";
import { createSpeechApi, SAY_ANONYMOUS_PER_MINUTE, SAY_MAX_CHARS, SAY_PER_MINUTE, SPEECH_PER_MINUTE } from "../src/server/speech.js";
import { khayaFromEnv, khayaSynthesizer, khayaTranscriber, khayaVoiceFromEnv, type Synthesis, type Synthesizer, type Transcriber, type Transcription } from "../src/speech/khaya.js";

/** A stand-in for api.khaya.ai: records each request and answers as told. */
let khaya: Server;
let base: string;
let seen: Array<{ url: string; headers: IncomingMessage["headers"]; body: Buffer }>;
let reply: { status: number; body: unknown };

beforeEach(async () => {
  seen = [];
  reply = { status: 200, body: { text: "Me pɛ sɛ me soma sika." } };
  khaya = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    seen.push({ url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks) });
    res.writeHead(reply.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise<void>((r) => khaya.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(khaya.address() as AddressInfo).port}/asr/v1`;
});
afterEach(() => new Promise<void>((r) => khaya.close(() => r())));

const wav = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);

describe("Khaya transcriber", () => {
  it("sends the raw audio with the key as a bearer token and the language as a query parameter", async () => {
    const t = khayaTranscriber({ apiKey: "test-key", baseUrl: base });
    expect(await t.transcribe(wav, "audio/wav", "twi")).toEqual({ ok: true, text: "Me pɛ sɛ me soma sika." });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("/asr/v1/transcribe?language=twi");
    expect(seen[0]!.headers.authorization).toBe("Bearer test-key");
    expect(seen[0]!.headers["content-type"]).toBe("audio/wav");
    expect([...seen[0]!.body]).toEqual([...wav]);
  });

  it("maps Khaya's error codes, in both of its shapes", async () => {
    const logged: string[] = [];
    const t = khayaTranscriber({ apiKey: "k", baseUrl: base, log: (l) => logged.push(l) });
    const cases: Array<[number, unknown, Transcription]> = [
      [400, { detail: { error: "DECODE_ERROR" } }, { ok: false, error: "bad_audio", code: "DECODE_ERROR" }],
      [401, { detail: "NOT_AUTHENTICATED" }, { ok: false, error: "rejected", code: "NOT_AUTHENTICATED" }],
      [402, { detail: { error: "INSUFFICIENT_CREDITS", balance: 3 } }, { ok: false, error: "no_credit", code: "INSUFFICIENT_CREDITS" }],
      [403, { detail: { error: "SUBSCRIPTION_PAYMENT_REQUIRED" } }, { ok: false, error: "rejected", code: "SUBSCRIPTION_PAYMENT_REQUIRED" }],
      [429, { detail: { error: "RATE_LIMIT_EXCEEDED", retry_after_seconds: 5 } }, { ok: false, error: "rate_limited", code: "RATE_LIMIT_EXCEEDED" }],
      [502, { detail: "UPSTREAM_TIMEOUT" }, { ok: false, error: "unavailable", code: "UPSTREAM_TIMEOUT" }],
    ];
    for (const [status, body, expected] of cases) {
      reply = { status, body };
      expect(await t.transcribe(wav, "audio/wav", "twi")).toEqual(expected);
    }
    // Operators hear about key and credit problems; the audio and text are never logged.
    expect(logged).toEqual(["Khaya speech: 401 NOT_AUTHENTICATED", "Khaya speech: 402 INSUFFICIENT_CREDITS", "Khaya speech: 403 SUBSCRIPTION_PAYMENT_REQUIRED"]);
  });

  it("treats an unreachable service or a reply without text as unavailable", async () => {
    const down = khayaTranscriber({ apiKey: "k", baseUrl: "http://127.0.0.1:9/asr/v1" });
    expect(await down.transcribe(wav, "audio/wav", "twi")).toEqual({ ok: false, error: "unavailable", code: null });
    reply = { status: 200, body: { nothing: true } };
    expect(await khayaTranscriber({ apiKey: "k", baseUrl: base }).transcribe(wav, "audio/wav", "twi")).toEqual({ ok: false, error: "unavailable", code: null });
  });

  it("is on only when KHAYA_API_KEY is set", () => {
    expect(khayaFromEnv({})).toBeNull();
    expect(khayaFromEnv({ KHAYA_API_KEY: "  " })).toBeNull();
    expect(khayaFromEnv({ KHAYA_API_KEY: "k" })).not.toBeNull();
  });
});

describe("/speech endpoints", () => {
  const signedIn = (r: ApiRequest) => (r.headers.authorization === "user-1" ? "user-1" : null);
  const fixed = (result: Transcription): Transcriber & { calls: number } => {
    const t = { calls: 0, transcribe: async () => (t.calls++, result) };
    return t;
  };
  const post = (handler: ReturnType<typeof createSpeechApi>, opts: { body?: unknown; type?: string; language?: string; user?: string } = {}) =>
    handler({
      method: "POST",
      path: "/speech/transcribe",
      query: { language: opts.language ?? "twi" },
      headers: { authorization: opts.user ?? "user-1", "content-type": opts.type ?? "audio/wav" },
      body: "body" in opts ? opts.body : wav,
    }) as Promise<{ status: number; body: any }>;

  it("reports whether Twi speech is switched on", async () => {
    const off = createSpeechApi({ authenticate: signedIn, transcriber: null });
    const on = createSpeechApi({ authenticate: signedIn, transcriber: fixed({ ok: true, text: "x" }) });
    const status = (h: typeof off) => h({ method: "GET", path: "/speech/status", query: {}, headers: { authorization: "user-1" }, body: undefined });
    expect((await status(off)).body).toEqual({ twi: false, twiVoice: false, englishVoice: false });
    expect((await status(on)).body).toEqual({ twi: true, twiVoice: false, englishVoice: false });
  });

  it("returns only the text, for signed-in users", async () => {
    const t = fixed({ ok: true, text: "Me pɛ sɛ me soma sika." });
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: t });
    expect(await post(handler)).toEqual({ status: 200, body: { text: "Me pɛ sɛ me soma sika." } });
    expect((await post(handler, { user: "someone" })).status).toBe(401);
    expect(t.calls).toBe(1);
  });

  it("refuses bad requests before calling Khaya, so they cost nothing", async () => {
    const t = fixed({ ok: true, text: "x" });
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: t });
    expect((await post(handler, { language: "fr" })).body.error).toBe("invalid_language");
    expect((await post(handler, { type: "application/json", body: { a: 1 } })).body.error).toBe("unsupported_audio");
    expect((await post(handler, { type: "audio/webm" })).body.error).toBe("unsupported_audio");
    expect((await post(handler, { body: new Uint8Array() })).body.error).toBe("no_speech");
    expect(t.calls).toBe(0);
    expect((await post(createSpeechApi({ authenticate: signedIn, transcriber: null }))).body.error).toBe("speech_not_configured");
  });

  it("limits each user to a few requests a minute", async () => {
    let clock = new Date("2026-12-18T10:00:00Z");
    const t = fixed({ ok: true, text: "x" });
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: t, now: () => clock });
    for (let i = 0; i < SPEECH_PER_MINUTE; i++) expect((await post(handler)).status).toBe(200);
    expect((await post(handler)).body.error).toBe("too_many_requests");
    clock = new Date("2026-12-18T10:01:01Z");
    expect((await post(handler)).status).toBe(200);
    expect(t.calls).toBe(SPEECH_PER_MINUTE + 1);
  });

  it("turns Khaya's failures into plain answers the app can act on", async () => {
    const answer = async (result: Transcription) => (await post(createSpeechApi({ authenticate: signedIn, transcriber: fixed(result) }))).body.error;
    expect(await answer({ ok: true, text: "" })).toBe("no_speech");
    expect(await answer({ ok: false, error: "bad_audio", code: "EMPTY_AUDIO" })).toBe("no_speech");
    expect(await answer({ ok: false, error: "rate_limited", code: null })).toBe("too_many_requests");
    expect(await answer({ ok: false, error: "no_credit", code: null })).toBe("speech_unavailable");
    expect(await answer({ ok: false, error: "rejected", code: null })).toBe("speech_unavailable");
  });

  it("accepts a recording over HTTP, larger than the JSON limit but capped", async () => {
    let got: Uint8Array | null = null;
    const t: Transcriber = { transcribe: async (audio) => ((got = audio), { ok: true, text: "ok" }) };
    const server = await serve(createSpeechApi({ authenticate: signedIn, transcriber: t }), 0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/speech/transcribe?language=twi`;
    try {
      const audio = new Uint8Array(200 * 1024).fill(7);
      const ok = await fetch(url, { method: "POST", headers: { authorization: "user-1", "content-type": "audio/wav" }, body: audio });
      expect(await ok.json()).toEqual({ text: "ok" });
      expect(got!.length).toBe(audio.length);
      const big = await fetch(url, { method: "POST", headers: { authorization: "user-1", "content-type": "audio/wav" }, body: new Uint8Array(1024 * 1024 + 1) });
      expect(big.status).toBe(413);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe("Khaya voice (text to speech)", () => {
  it("asks for MP3 in the female voice and returns the audio", async () => {
    const t = khayaSynthesizer({ apiKey: "test-key", baseUrl: base.replace("/asr/v1", "/tts/v1"), fetch: async (url, init) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: Buffer.from(String(init.body)) });
      return new Response(new Uint8Array([73, 68, 51]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
    } });
    expect(await t.synthesize("Wo sika: sidi 1250.", "twi")).toEqual({ ok: true, audio: new Uint8Array([73, 68, 51]), contentType: "audio/mpeg" });
    expect(seen[0]!.url).toBe(base.replace("/asr/v1", "/tts/v1") + "/synthesize");
    expect((seen[0]!.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(JSON.parse(seen[0]!.body.toString())).toEqual({ text: "Wo sika: sidi 1250.", language: "twi", speaker_id: "female", format: "mp3" });
  });

  it("maps errors like speech to text, and an empty reply is unavailable", async () => {
    const logged: string[] = [];
    const answer = (status: number, body: BodyInit | null) =>
      khayaSynthesizer({ apiKey: "k", log: (l) => logged.push(l), fetch: async () => new Response(body, { status }) }).synthesize("Yoo", "twi");
    expect(await answer(402, JSON.stringify({ detail: { error: "INSUFFICIENT_CREDITS" } }))).toEqual({ ok: false, error: "no_credit", code: "INSUFFICIENT_CREDITS" });
    expect(await answer(429, JSON.stringify({ detail: { error: "RATE_LIMIT_EXCEEDED" } }))).toEqual({ ok: false, error: "rate_limited", code: "RATE_LIMIT_EXCEEDED" });
    expect(await answer(200, null)).toEqual({ ok: false, error: "unavailable", code: null });
    expect(logged).toEqual(["Khaya voice: 402 INSUFFICIENT_CREDITS"]);
    expect(await khayaSynthesizer({ apiKey: "k", baseUrl: "http://127.0.0.1:9/tts/v1" }).synthesize("Yoo", "twi")).toEqual({ ok: false, error: "unavailable", code: null });
  });

  it("is on only when KHAYA_API_KEY is set", () => {
    expect(khayaVoiceFromEnv({})).toBeNull();
    expect(khayaVoiceFromEnv({ KHAYA_API_KEY: "k" })).not.toBeNull();
  });
});

describe("/speech/say", () => {
  const signedIn = (r: ApiRequest) => (r.headers.authorization === "user-1" ? "user-1" : null);
  const counting = (result: Synthesis = { ok: true, audio: new Uint8Array([1, 2, 3]), contentType: "audio/mpeg" }): Synthesizer & { calls: string[] } => {
    const s = { calls: [] as string[], synthesize: async (text: string) => (s.calls.push(text), result) };
    return s;
  };
  const say = (handler: ReturnType<typeof createSpeechApi>, text: unknown, user: string | null = "user-1", language: unknown = "twi") =>
    handler({ method: "POST", path: "/speech/say", query: {}, headers: user ? { authorization: user } : {}, body: { text, language } }) as Promise<{ status: number; body: any }>;

  it("returns the audio as base64 and says whether the voice is on", async () => {
    const voice = counting();
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: null, synthesizer: voice });
    expect(await say(handler, "Wo sika: sidi 1250.")).toEqual({ status: 200, body: { audio: "AQID", type: "audio/mpeg" } });
    expect((await handler({ method: "GET", path: "/speech/status", query: {}, headers: {}, body: undefined })).body).toEqual({ twi: false, twiVoice: true, englishVoice: false });
    expect((await say(createSpeechApi({ authenticate: signedIn, transcriber: null }), "Yoo")).body.error).toBe("voice_not_configured");
  });

  it("refuses empty, too long or unknown-language text before calling Khaya", async () => {
    const voice = counting();
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: null, synthesizer: voice });
    expect((await say(handler, "  ")).body.error).toBe("invalid_text");
    expect((await say(handler, "a".repeat(SAY_MAX_CHARS + 1))).body.error).toBe("invalid_text");
    expect((await say(handler, 5)).body.error).toBe("invalid_text");
    expect((await say(handler, "Yoo", "user-1", "fr")).body.error).toBe("invalid_language");
    expect(voice.calls).toEqual([]);
  });

  it("doesn't pay twice for a sentence said recently, and repeats don't count against the limit", async () => {
    const voice = counting();
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: null, synthesizer: voice });
    for (let i = 0; i < SAY_PER_MINUTE + 5; i++) expect((await say(handler, "Akwaaba")).status).toBe(200);
    expect(voice.calls).toEqual(["Akwaaba"]);
  });

  it("limits each user, and everyone not signed in together (onboarding)", async () => {
    let clock = new Date("2026-12-18T10:00:00Z");
    const voice = counting();
    const handler = createSpeechApi({ authenticate: signedIn, transcriber: null, synthesizer: voice, now: () => clock });
    for (let i = 0; i < SAY_PER_MINUTE; i++) expect((await say(handler, `user ${i}`)).status).toBe(200);
    expect((await say(handler, "one more")).body.error).toBe("too_many_requests");
    for (let i = 0; i < SAY_ANONYMOUS_PER_MINUTE; i++) expect((await say(handler, `visitor ${i}`, null)).status).toBe(200);
    expect((await say(handler, "visitor more", null)).body.error).toBe("too_many_requests");
    expect((await say(handler, "visitor more", "someone-unknown")).body.error).toBe("too_many_requests");
    clock = new Date("2026-12-18T10:01:01Z");
    expect((await say(handler, "visitor more", null)).status).toBe(200);
  });

  it("tells the app when the voice isn't working, so replies are only shown", async () => {
    const failing = (error: "unavailable" | "rate_limited" | "no_credit") => createSpeechApi({ authenticate: signedIn, transcriber: null, synthesizer: counting({ ok: false, error, code: null }) });
    expect((await say(failing("unavailable"), "Yoo")).body.error).toBe("voice_unavailable");
    expect((await say(failing("no_credit"), "Yoo")).body.error).toBe("voice_unavailable");
    expect((await say(failing("rate_limited"), "Yoo")).body.error).toBe("too_many_requests");
  });
});
