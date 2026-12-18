/** Abena AI's Ghanaian English and Twi voices, from Abena's own reference (read 18 Dec 2026). */
import { describe, expect, it } from "vitest";
import { ABENA_API_URL, abenaSynthesizer, abenaVoiceFromEnv, firstVoice } from "../src/speech/abena.js";
import { khayaSynthesizer, type Synthesis, type Synthesizer } from "../src/speech/khaya.js";
import { createSpeechApi } from "../src/server/speech.js";

type Call = { url: string; init: RequestInit };

function stub(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  return { calls, fetch };
}

const WAV = Buffer.from("RIFF....WAVE").toString("base64");

describe("abenaSynthesizer", () => {
  it("posts the sentence with Akua's voice for English and Abena's for Twi, and returns the WAV", async () => {
    const s = stub(200, { status: "success", voice: "akua_eng", audio_base64: WAV, duration_seconds: 1.2, mime_type: "audio/wav", quality: "medium" });
    const voice = abenaSynthesizer({ apiKey: "key-1", fetch: s.fetch, newKey: () => "idem-1" });
    const english = await voice.synthesize("You have 1,250 cedis.", "eng");
    expect(english).toEqual({ ok: true, audio: new Uint8Array(Buffer.from("RIFF....WAVE")), contentType: "audio/wav" });
    await voice.synthesize("Wo sika", "twi");
    expect(s.calls[0]!.url).toBe(`${ABENA_API_URL}/tts/synthesize/`);
    expect(s.calls[0]!.init.method).toBe("POST");
    expect(s.calls[0]!.init.headers).toEqual({ Authorization: "Bearer key-1", "Content-Type": "application/json", "Idempotency-Key": "idem-1" });
    expect(JSON.parse(String(s.calls[0]!.init.body))).toEqual({ text: "You have 1,250 cedis.", voice: "akua_eng", speed: 1 });
    expect(JSON.parse(String(s.calls[1]!.init.body)).voice).toBe("abena_twi_medium");
    expect(voice.speaks).toEqual(["eng", "twi"]);
  });

  it("uses a new Idempotency-Key for each new sentence", async () => {
    const s = stub(200, { audio_base64: WAV, mime_type: "audio/wav" });
    const voice = abenaSynthesizer({ apiKey: "k", fetch: s.fetch });
    await voice.synthesize("One", "eng");
    await voice.synthesize("Two", "eng");
    const keys = s.calls.map((c) => (c.init.headers as Record<string, string>)["Idempotency-Key"]!);
    expect(keys[0]).not.toBe(keys[1]);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
  });

  it("maps Abena's errors, and tells operators (never the sentence) about key and credit problems", async () => {
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    const result = async (status: number, body: unknown = {}) => abenaSynthesizer({ apiKey: "k", fetch: stub(status, body).fetch, log }).synthesize("Secret name Kofi", "eng");
    expect(await result(429)).toEqual({ ok: false, error: "rate_limited", code: null });
    expect(await result(402, { error: "insufficient_credits" })).toEqual({ ok: false, error: "no_credit", code: "insufficient_credits" });
    expect(await result(401)).toMatchObject({ ok: false, error: "rejected" });
    expect(await result(503, { error: "generation_failed" })).toEqual({ ok: false, error: "unavailable", code: "generation_failed" });
    expect(await result(200, { status: "success" })).toMatchObject({ ok: false, error: "unavailable" });
    expect(lines).toEqual(["Abena voice: 402 insufficient_credits", "Abena voice: 401"]);
    expect(lines.join(" ")).not.toContain("Kofi");
  });

  it("reports a network failure as unavailable and refuses text over 500 characters without sending", async () => {
    const down = abenaSynthesizer({ apiKey: "k", fetch: async () => Promise.reject(new Error("offline")) });
    expect(await down.synthesize("Hi", "eng")).toEqual({ ok: false, error: "unavailable", code: null });
    const s = stub(200, { audio_base64: WAV });
    expect(await abenaSynthesizer({ apiKey: "k", fetch: s.fetch }).synthesize("a".repeat(501), "eng")).toMatchObject({ ok: false, error: "bad_audio" });
    expect(s.calls).toEqual([]);
  });

  it("is on only when ABENA_API_KEY is set", () => {
    expect(abenaVoiceFromEnv({})).toBeNull();
    expect(abenaVoiceFromEnv({ ABENA_API_KEY: "  " })).toBeNull();
    expect(abenaVoiceFromEnv({ ABENA_API_KEY: "k" })?.speaks).toEqual(["eng", "twi"]);
  });
});

describe("firstVoice", () => {
  const fixed = (speaks: ("eng" | "twi")[], result: Synthesis, calls: string[], name: string): Synthesizer => ({
    speaks,
    synthesize: async (_t, language) => (calls.push(`${name}:${language}`), result),
  });
  const ok: Synthesis = { ok: true, audio: new Uint8Array([1]), contentType: "audio/wav" };

  it("uses Abena first and Khaya for Twi when Abena fails; English has no Khaya fallback", async () => {
    const calls: string[] = [];
    const voice = firstVoice([fixed(["eng", "twi"], { ok: false, error: "no_credit", code: null }, calls, "abena"), fixed(["twi"], ok, calls, "khaya")])!;
    expect(voice.speaks).toEqual(["eng", "twi"]);
    expect(await voice.synthesize("Yoo", "twi")).toEqual(ok);
    expect(await voice.synthesize("Hi", "eng")).toMatchObject({ ok: false, error: "no_credit" });
    expect(calls).toEqual(["abena:twi", "khaya:twi", "abena:eng"]);
  });

  it("is off with no voices, and Khaya alone speaks only Twi", () => {
    expect(firstVoice([null, null])).toBeNull();
    expect(firstVoice([null, khayaSynthesizer({ apiKey: "k" })])!.speaks).toEqual(["twi"]);
  });

  it("lets the app know which languages have a server voice", async () => {
    const status = async (synthesizer: Synthesizer | null) =>
      (await createSpeechApi({ authenticate: () => null, transcriber: null, synthesizer })({ method: "GET", path: "/speech/status", query: {}, headers: {}, body: undefined })).body;
    expect(await status(firstVoice([null, khayaSynthesizer({ apiKey: "k" })]))).toEqual({ twi: false, twiVoice: true, englishVoice: false });
    expect(await status(firstVoice([abenaSynthesizer({ apiKey: "k" })]))).toEqual({ twi: false, twiVoice: true, englishVoice: true });
  });

  it("refuses English on the say route when only Khaya (Twi) is on", async () => {
    const handler = createSpeechApi({ authenticate: () => null, transcriber: null, synthesizer: firstVoice([khayaSynthesizer({ apiKey: "k", fetch: async () => Promise.reject(new Error("not called")) })]) });
    const res = (await handler({ method: "POST", path: "/speech/say", query: {}, headers: {}, body: { text: "Hello", language: "eng" } })) as { status: number; body: { error: string } };
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("voice_not_configured");
  });
});
