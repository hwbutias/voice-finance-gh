/** Twi speech input (decision 3): WAV encoding, end-of-speech detection and the server round trip. */
import { describe, expect, it } from "vitest";
import { ServerSpeech, serverTranscribe, type Recorder, type Recording, type Transcribe } from "./server-speech";
import { encodeWav, Endpointer, resample, rms, SPEECH_RATE } from "./wav";

describe("WAV recording", () => {
  it("writes a 16 kHz, 16-bit mono PCM header and the samples", () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]));
    const view = new DataView(wav.buffer);
    const text = (at: number) => String.fromCharCode(...wav.slice(at, at + 4));
    expect(wav.length).toBe(44 + 8);
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(SPEECH_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 16383]);
  });

  it("costs about the real duration: one second is 32,000 bytes of audio", () => {
    expect(encodeWav(new Float32Array(SPEECH_RATE)).length - 44).toBe(32_000);
  });

  it("down-samples 48 kHz to 16 kHz by averaging", () => {
    const out = resample(new Float32Array([0.3, 0.3, 0.3, 0.6, 0.6, 0.6]), 48_000);
    expect(out.length).toBe(2);
    expect(out[0]).toBeCloseTo(0.3);
    expect(out[1]).toBeCloseTo(0.6);
    expect(resample(new Float32Array([1, 2]), SPEECH_RATE)).toEqual(new Float32Array([1, 2]));
  });

  it("measures loudness", () => {
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rms(new Float32Array())).toBe(0);
  });
});

describe("Endpointer", () => {
  const settings = { speechLevel: 0.1, endSilenceSec: 1, noSpeechSec: 3, maxSec: 5 };

  it("ends after speech followed by a pause", () => {
    const e = new Endpointer(settings);
    expect(e.push(0, 0.5)).toBe("listening");
    expect(e.push(0.5, 0.5)).toBe("listening");
    expect(e.push(0, 0.5)).toBe("listening");
    expect(e.push(0, 0.5)).toBe("done");
  });

  it("gives up when nobody speaks", () => {
    const e = new Endpointer(settings);
    expect(e.push(0.01, 2)).toBe("listening");
    expect(e.push(0.01, 1)).toBe("no_speech");
  });

  it("never records longer than the limit", () => {
    const e = new Endpointer(settings);
    for (let i = 0; i < 4; i++) expect(e.push(0.5, 1)).toBe("listening");
    expect(e.push(0.5, 1)).toBe("done");
  });
});

class FakeRecorder implements Recorder {
  available = true;
  stops = 0;
  constructor(private result: Recording) {}
  record = async () => this.result;
  stop = () => void this.stops++;
}

describe("ServerSpeech", () => {
  const speechAt48k: Recording = { samples: new Float32Array(48_000).fill(0.2), sampleRate: 48_000 };

  it("sends a 16 kHz WAV in Twi and returns the text", async () => {
    const sent: Array<{ size: number; language: string }> = [];
    const transcribe: Transcribe = async (wav, language) => (sent.push({ size: wav.length, language }), { ok: true, text: "Me pɛ sɛ me soma sika" });
    const speech = new ServerSpeech(new FakeRecorder(speechAt48k), transcribe);
    expect(speech.language).toBe("twi");
    expect(await speech.listen(() => {})).toEqual({ ok: true, text: "Me pɛ sɛ me soma sika", confidence: null });
    expect(sent).toEqual([{ size: 44 + 32_000, language: "twi" }]);
  });

  it("passes on microphone problems without calling the server", async () => {
    let calls = 0;
    const transcribe: Transcribe = async () => (calls++, { ok: true, text: "x" });
    for (const error of ["no_speech", "not_allowed", "aborted", "failed"] as const)
      expect(await new ServerSpeech(new FakeRecorder({ error }), transcribe).listen(() => {})).toEqual({ ok: false, error });
    expect(calls).toBe(0);
  });

  it("maps the server's answers to what the conversation says", async () => {
    const heard = (answer: Awaited<ReturnType<Transcribe>>) => new ServerSpeech(new FakeRecorder(speechAt48k), async () => answer).listen(() => {});
    expect(await heard({ ok: false, error: "no_speech" })).toEqual({ ok: false, error: "no_speech" });
    expect(await heard({ ok: false, error: "too_many_requests" })).toEqual({ ok: false, error: "busy" });
    expect(await heard({ ok: false, error: "speech_unavailable" })).toEqual({ ok: false, error: "service" });
    expect(await heard({ ok: false, error: "unauthenticated" })).toEqual({ ok: false, error: "failed" });
    expect(await heard({ ok: true, text: "" })).toEqual({ ok: false, error: "no_speech" });
    const offline = new ServerSpeech(new FakeRecorder(speechAt48k), async () => Promise.reject(new Error("offline")));
    expect(await offline.listen(() => {})).toEqual({ ok: false, error: "service" });
  });

  it("stopping stops the recorder", () => {
    const recorder = new FakeRecorder(speechAt48k);
    new ServerSpeech(recorder, async () => ({ ok: true, text: "" })).stop();
    expect(recorder.stops).toBe(1);
  });

  it("posts the recording as audio/wav with the language", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ text: "Yoo" }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await serverTranscribe("/api", fetchFn)(new Uint8Array([1, 2]), "twi")).toEqual({ ok: true, text: "Yoo" });
    expect(seen!.url).toBe("/api/speech/transcribe?language=twi");
    expect((seen!.init.headers as Record<string, string>)["Content-Type"]).toBe("audio/wav");
    const failing = (async () => new Response(JSON.stringify({ error: "too_many_requests" }), { status: 429 })) as unknown as typeof fetch;
    expect(await serverTranscribe("/api", failing)(new Uint8Array([1]), "twi")).toEqual({ ok: false, error: "too_many_requests" });
  });
});
