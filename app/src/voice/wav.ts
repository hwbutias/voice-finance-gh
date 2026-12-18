/**
 * Turning microphone samples into the recording Khaya recommends (16 kHz, 16-bit mono WAV),
 * and deciding when the speaker has finished. Plain functions, so they can be tested
 * without a microphone.
 */

export const SPEECH_RATE = 16_000;

/** Down-sample by averaging each output sample's share of the input (a simple low-pass). */
export function resample(input: Float32Array, fromRate: number, toRate = SPEECH_RATE): Float32Array {
  if (fromRate === toRate) return input.slice();
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.min(input.length, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    out[i] = sum / (end - start);
  }
  return out;
}

/** A 16-bit PCM mono WAV file. */
export function encodeWav(samples: Float32Array, rate = SPEECH_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per frame
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

/** Loudness of one chunk of samples (root mean square). */
export function rms(chunk: Float32Array): number {
  let sum = 0;
  for (const s of chunk) sum += s * s;
  return chunk.length ? Math.sqrt(sum / chunk.length) : 0;
}

export type EndpointSettings = {
  /** Louder than this counts as speech. */
  speechLevel: number;
  /** After speech, this much quiet ends the request. */
  endSilenceSec: number;
  /** No speech at all within this time: give up. */
  noSpeechSec: number;
  /** Never record longer than this. */
  maxSec: number;
};

export const ENDPOINT: EndpointSettings = { speechLevel: 0.02, endSilenceSec: 1.2, noSpeechSec: 6, maxSec: 15 };

/** Decides, chunk by chunk, whether the speaker has finished. */
export class Endpointer {
  private elapsed = 0;
  private quiet = 0;
  private heardSpeech = false;

  constructor(private readonly settings: EndpointSettings = ENDPOINT) {}

  get spoke(): boolean {
    return this.heardSpeech;
  }

  /** Feed one chunk's loudness and length. */
  push(level: number, seconds: number): "listening" | "done" | "no_speech" {
    this.elapsed += seconds;
    if (level >= this.settings.speechLevel) {
      this.heardSpeech = true;
      this.quiet = 0;
    } else {
      this.quiet += seconds;
    }
    if (this.heardSpeech && this.quiet >= this.settings.endSilenceSec) return "done";
    if (this.elapsed >= this.settings.maxSec) return this.heardSpeech ? "done" : "no_speech";
    if (!this.heardSpeech && this.elapsed >= this.settings.noSpeechSec) return "no_speech";
    return "listening";
  }
}
