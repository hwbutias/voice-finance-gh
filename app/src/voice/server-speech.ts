/**
 * Twi speech input (decision 3): record on the phone, send the recording to our server,
 * which asks Khaya AI for the text. The phone never holds a Khaya key.
 *
 * The recording is made here as 16 kHz mono WAV (what Khaya recommends, and it costs about
 * the real duration). Listening ends by itself when the speaker stops, or after 15 seconds.
 * Nothing is kept on the phone or on our server: only the text comes back.
 */

import type { Heard, HeardError, SpeechInput } from "./speech";
import { encodeWav, Endpointer, resample, rms } from "./wav";

/** One recording: resolves with the samples when the speaker has finished. */
export type Recording = { samples: Float32Array; sampleRate: number } | { error: "no_speech" | "not_allowed" | "failed" | "aborted" };

export interface Recorder {
  readonly available: boolean;
  record(): Promise<Recording>;
  stop(): void;
}

/** Sends a WAV recording to our server; returns the text or the server's error code. */
export type Transcribe = (wav: Uint8Array, language: "twi" | "eng") => Promise<{ ok: true; text: string } | { ok: false; error: string }>;

const ERRORS: Record<string, HeardError> = {
  no_speech: "no_speech",
  too_many_requests: "busy",
  speech_unavailable: "service",
  speech_not_configured: "service",
};

export class ServerSpeech implements SpeechInput {
  constructor(
    private readonly recorder: Recorder,
    private readonly transcribe: Transcribe,
    readonly language: "twi" | "eng" = "twi",
  ) {}

  get available(): boolean {
    return this.recorder.available;
  }

  async listen(_onPartial: (text: string) => void): Promise<Heard> {
    // No words as they come: Khaya returns the whole transcript at the end.
    const recording = await this.recorder.record();
    if ("error" in recording) return { ok: false, error: recording.error };
    const wav = encodeWav(resample(recording.samples, recording.sampleRate));
    let answer: Awaited<ReturnType<Transcribe>>;
    try {
      answer = await this.transcribe(wav, this.language);
    } catch {
      return { ok: false, error: "service" };
    }
    if (answer.ok) return answer.text ? { ok: true, text: answer.text, confidence: null } : { ok: false, error: "no_speech" };
    return { ok: false, error: ERRORS[answer.error] ?? "failed" };
  }

  stop(): void {
    this.recorder.stop();
  }
}

/** POST /api/speech/transcribe with this device's session. */
export function serverTranscribe(baseUrl = "/api", fetchFn: typeof fetch = (...a) => fetch(...a)): Transcribe {
  return async (wav, language) => {
    const headers: Record<string, string> = { "Content-Type": "audio/wav" };
    const session = typeof localStorage === "undefined" ? null : localStorage.getItem("session");
    if (session) headers.Authorization = `Bearer ${session}`;
    const res = await fetchFn(`${baseUrl}/speech/transcribe?language=${language}`, { method: "POST", headers, body: new Blob([new Uint8Array(wav)], { type: "audio/wav" }) });
    const body = (await res.json().catch(() => ({}))) as { text?: unknown; error?: unknown };
    if (res.ok && typeof body.text === "string") return { ok: true, text: body.text };
    return { ok: false, error: typeof body.error === "string" ? body.error : "failed" };
  };
}

/**
 * The browser microphone, through the Web Audio API. ScriptProcessorNode is old but works in
 * every browser we target; its output is left silent, so nothing is played back.
 */
export class BrowserRecorder implements Recorder {
  private finish: ((r: Recording) => void) | null = null;

  get available(): boolean {
    return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";
  }

  async record(): Promise<Recording> {
    if (!this.available) return { error: "failed" };
    this.stop();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      return { error: error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError") ? "not_allowed" : "failed" };
    }
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    const endpointer = new Endpointer();
    return new Promise<Recording>((resolve) => {
      const done = (result: Recording) => {
        if (!this.finish) return;
        this.finish = null;
        processor.onaudioprocess = null;
        source.disconnect();
        processor.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        void context.close();
        resolve(result);
      };
      this.finish = done;
      processor.onaudioprocess = (e) => {
        const chunk = new Float32Array(e.inputBuffer.getChannelData(0));
        chunks.push(chunk);
        const state = endpointer.push(rms(chunk), chunk.length / context.sampleRate);
        if (state === "no_speech") done({ error: "no_speech" });
        else if (state === "done") {
          const samples = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
          let at = 0;
          for (const c of chunks) samples.set(c, (at += c.length) - c.length);
          done({ samples, sampleRate: context.sampleRate });
        }
      };
      source.connect(processor);
      processor.connect(context.destination);
    });
  }

  stop(): void {
    this.finish?.({ error: "aborted" });
  }
}
