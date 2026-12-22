/** Talking hands-free: what a voice says, when it has finished, and the words that end it. */
import { describe, expect, it, vi } from "vitest";
import { endsConversation } from "./conversation";
import { endOnce, speakable, spokenReply } from "./voice-out";
import { AppVoice, TwiVoice, type Play, type Say } from "./twi-voice";
import { BrowserVoice } from "./voice-out";

describe("speakable", () => {
  it("reads codes as star … hash and phone numbers digit by digit, without quotation marks", () => {
    expect(speakable("Tap “Open *170#”.")).toBe("Tap Open star 1 7 0 hash.");
    expect(speakable("send 20 cedis to 024 400 1250")).toBe("send 20 cedis to 0 2 4, 4 0 0, 1 2 5 0");
    expect(speakable("to 0244001250.")).toBe("to 0 2 4, 4 0 0, 1 2 5 0.");
    expect(speakable("GH₵1,250 in 2025")).toBe("GH₵1,250 in 2025");
  });

  it("is used for the MTN menu reply", () => {
    const text = spokenReply({ kind: "ussd", handoff: { code: "*170#", purpose: "send", send: { amount: 2000 as never, national: "0244001250", reference: "Food" } } }, { language: "en", hideBalances: false })!;
    expect(text).toContain("20 Ghana cedis to 0 2 4, 4 0 0, 1 2 5 0, reference Food");
    expect(text).toContain("Tap Open star 1 7 0 hash");
    expect(text).not.toMatch(/[*#“”]/);
  });
});

describe("endOnce", () => {
  it("calls back once, when the voice finishes or after a fallback time, never after a stop", () => {
    vi.useFakeTimers();
    const ended = vi.fn();
    const utterance = { lang: "", voice: null, rate: 1, onend: null as (() => void) | null };
    endOnce("Hello", ended, () => false, utterance);
    utterance.onend!();
    vi.advanceTimersByTime(10_000);
    expect(ended).toHaveBeenCalledTimes(1);
    const late = vi.fn();
    endOnce("Hello there", late, () => false);
    vi.advanceTimersByTime(2_999);
    expect(late).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(late).toHaveBeenCalledTimes(1);
    const stopped = vi.fn();
    endOnce("Hi", stopped, () => true);
    vi.advanceTimersByTime(10_000);
    expect(stopped).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("AppVoice end of speech", () => {
  class Phone extends BrowserVoice {
    override get available() { return true; }
    override speak(_text: string, onEnd?: () => void) { onEnd?.(); }
    override stop() {}
  }
  it("tells the chat when a server clip has played, and when the phone voice took over", async () => {
    let finish: (() => void) | undefined;
    const play: Play = (_src, onEnded) => ((finish = onEnded), { stop: () => {} });
    const ok: Say = async () => ({ audio: "UklG", type: "audio/wav" });
    const voice = new AppVoice(new Phone(), new TwiVoice(ok, play), new TwiVoice(ok, play, "eng"));
    voice.englishOn = true;
    const ended = vi.fn();
    voice.speak("Hello", ended);
    await new Promise((r) => setTimeout(r, 0));
    finish!();
    expect(ended).toHaveBeenCalledTimes(1);
    const failing: Say = async () => null;
    const fallback = new AppVoice(new Phone(), new TwiVoice(ok, play), new TwiVoice(failing, play, "eng"));
    fallback.englishOn = true;
    const after = vi.fn();
    fallback.speak("Hello", after);
    await new Promise((r) => setTimeout(r, 0));
    expect(after).toHaveBeenCalledTimes(1);
  });
});

describe("endsConversation", () => {
  it("ends on stop, bye or thanks said on their own, in English and Twi", () => {
    for (const w of ["stop", "Stop.", "okay bye", "Thank you", "that's all", "gyae", "Meda wo ase", "no thanks"]) expect(endsConversation(w)).toBe(true);
    for (const w of ["stop my rule", "send 20 cedis to 024 123 4567", "thank you, send it", "yes"]) expect(endsConversation(w)).toBe(false);
  });
});
