/** Real-microphone flow with a stand-in microphone: same checks as typing, plus the voice rules. */
import { describe, expect, it } from "vitest";
import type { TextAnswer, TextAssistant } from "./assistant";
import { mentionsSecret, VoiceSession, type AssistantMessage } from "./session";
import type { Heard, SpeechInput } from "./speech";

class FakeMic implements SpeechInput {
  available = true;
  stops = 0;
  private pending: ((h: Heard) => void) | null = null;
  constructor(private script: Array<string | Heard>) {}
  listen(onPartial: (text: string) => void): Promise<Heard> {
    const next = this.script.shift() ?? { ok: false, error: "no_speech" };
    if (next === "hold") return new Promise((resolve) => (this.pending = resolve));
    if (typeof next === "string") {
      const words = next.split(" ");
      words.forEach((_, i) => onPartial(words.slice(0, i + 1).join(" ")));
      return Promise.resolve({ ok: true, text: next, confidence: 0.9 });
    }
    return Promise.resolve(next);
  }
  stop() {
    this.stops += 1;
    this.pending?.({ ok: false, error: "aborted" });
    this.pending = null;
  }
}

class Assistant implements TextAssistant {
  asked: string[] = [];
  async kind() {
    return "demo_rules" as const;
  }
  async interpret(text: string): Promise<TextAnswer> {
    this.asked.push(text);
    return {
      ok: true,
      draft: { intent: "money_transfer", language: "en", currency: "GHS", amount_minor: 2000, source_account_id: "telecel-cash-main", recipient: { type: "contact_name", name: "Kofi" }, reference: null, status: "draft" },
    };
  }
}

const make = (script: Array<string | Heard>) => {
  const mic = new FakeMic(script);
  const assistant = new Assistant();
  return { mic, assistant, voice: new VoiceSession({ delay: async () => {}, assistant, speech: mic }) };
};
const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("VoiceSession.listen()", () => {
  it("turns what was heard into the usual confirmation card", async () => {
    const { voice, assistant } = make(["Send Kofi 20 cedis"]);
    expect(voice.canListen).toBe(true);
    await voice.listen();
    expect(assistant.asked).toEqual(["Send Kofi 20 cedis"]);
    expect(voice.getState().messages[0]).toEqual({ from: "user", text: "Send Kofi 20 cedis" });
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared).toMatchObject({ amount: 2000, recipientName: "Kofi Asante" });
  });

  it("shows the words while listening, and cancel stops the microphone", async () => {
    const { voice, mic } = make(["hold"]);
    const done = voice.listen();
    await Promise.resolve();
    expect(voice.getState().phase).toBe("listening");
    voice.cancel();
    await done;
    expect(mic.stops).toBeGreaterThan(0);
    expect(voice.getState().phase).toBe("ready");
    expect(last(voice)).toEqual({ kind: "cancelled" });
  });

  it("asks to repeat when recognition is unsure, and sends nothing", async () => {
    const { voice, assistant } = make([{ ok: true, text: "send coffee twenty", confidence: 0.3 }]);
    await voice.listen();
    expect(last(voice)).toEqual({ kind: "say_again" });
    expect(assistant.asked).toEqual([]);
  });

  it("explains microphone problems", async () => {
    const { voice } = make([{ ok: false, error: "not_allowed" }]);
    await voice.listen();
    expect(last(voice)).toEqual({ kind: "mic_problem", problem: "not_allowed" });
    expect(voice.getState().phase).toBe("ready");
  });

  it("talking over a reply: silence or mumbling while it speaks says nothing (the reply isn't cut off)", async () => {
    const saying = "Your MTN airtime is 3 Ghana cedis 20 pesewas. Anything else?";
    const { voice, assistant } = make([{ ok: false, error: "no_speech" }, { ok: true, text: "uh", confidence: 0.2 }, "send Kofi 20 cedis"]);
    const before = voice.getState().messages.length;
    await voice.listen(saying);
    await voice.listen(saying);
    expect(voice.getState().messages.length).toBe(before);
    expect(voice.getState().phase).toBe("ready");
    // Real words while it talks are taken at once.
    await voice.listen(saying);
    expect(assistant.asked).toEqual(["send Kofi 20 cedis"]);
  });

  it("never passes on a PIN, spoken or typed", async () => {
    const { voice, assistant } = make(["my PIN is 1234 send Kofi 20"]);
    await voice.listen();
    expect(last(voice)).toEqual({ kind: "secret_warning" });
    await voice.ask("the OTP is 556677");
    expect(last(voice)).toEqual({ kind: "secret_warning" });
    expect(assistant.asked).toEqual([]);
  });

  it("turns the microphone off when the user confirms (authentication)", async () => {
    const { voice, mic } = make(["Send Kofi 20 cedis"]);
    await voice.listen();
    const before = mic.stops;
    await voice.confirm();
    expect(voice.getState().phase).toBe("authentication");
    expect(mic.stops).toBe(before + 1);
    await voice.listen();
    expect(voice.getState().phase).toBe("authentication");
  });

  it("is unavailable without speech recognition or without an assistant", () => {
    const mic = new FakeMic([]);
    mic.available = false;
    expect(new VoiceSession({ speech: mic, assistant: new Assistant() }).canListen).toBe(false);
    expect(new VoiceSession({ speech: new FakeMic([]) }).canListen).toBe(false);
  });
});

describe("mentionsSecret", () => {
  it("catches credential words, not ordinary requests", () => {
    for (const t of ["My PIN is 1234", "password: abc", "the otp is 1234", "here's the one-time code", "verification code 9981"]) expect(mentionsSecret(t)).toBe(true);
    for (const t of ["Send Ama 20 cedis", "What's my balance?", "Pay Kofi for the pins and needles"]) expect(mentionsSecret(t)).toBe(false);
  });
});
