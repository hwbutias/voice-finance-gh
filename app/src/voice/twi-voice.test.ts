/** Spoken Twi (decision 3): amounts as words, the server round trip, and which voice speaks. */
import { describe, expect, it } from "vitest";
import { AppVoice, sayMoneyTw, serverSay, TwiVoice, type Play, type Say } from "./twi-voice";
import { BrowserVoice, spokenReply } from "./voice-out";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("sayMoneyTw", () => {
  it("turns amounts into words the Twi voice can read", () => {
    expect(sayMoneyTw("Wo sika: MTN MoMo: GH₵1,250.00 · GCB Savings: GH₵3,000.00.")).toBe("Wo sika: MTN MoMo: sidi 1250, GCB Savings: sidi 3000.");
    expect(sayMoneyTw("GH₵12.05")).toBe("sidi 12 ne pesewa 5");
    expect(sayMoneyTw("GH₵0.50")).toBe("pesewa 50");
    expect(sayMoneyTw("GH₵0.00")).toBe("sidi 0");
    expect(sayMoneyTw("MTN: GHS200.00")).toBe("MTN: sidi 200");
  });
});

/** Records what was asked of the server and what was played. */
function fakes(answer: Awaited<ReturnType<Say>> = { audio: "SUQz", type: "audio/mpeg" }) {
  const asked: string[] = [];
  const played: string[] = [];
  let stopped = 0;
  let release: (() => void) | null = null;
  let hold = false;
  const say: Say = (text) => {
    asked.push(text);
    if (!hold) return Promise.resolve(answer);
    return new Promise((resolve) => (release = () => resolve(answer)));
  };
  const play: Play = (src) => (played.push(src), { stop: () => void stopped++ });
  return { say, play, asked, played, stopped: () => stopped, holdNext: () => (hold = true), release: () => release?.() };
}

describe("TwiVoice", () => {
  it("asks our server for the sentence (amounts as words) and plays it", async () => {
    const f = fakes();
    new TwiVoice(f.say, f.play).speak("Wo sika: GH₵4,850.00.");
    await tick();
    expect(f.asked).toEqual(["Wo sika: sidi 4850."]);
    expect(f.played).toEqual(["data:audio/mpeg;base64,SUQz"]);
  });

  it("replays a recent sentence without asking again", async () => {
    const f = fakes();
    const voice = new TwiVoice(f.say, f.play);
    voice.speak("Akwaaba");
    await tick();
    voice.speak("Akwaaba");
    expect(f.asked).toEqual(["Akwaaba"]);
    expect(f.played).toHaveLength(2);
  });

  it("a newer sentence wins over one still loading, and stop silences it", async () => {
    const f = fakes();
    const voice = new TwiVoice(f.say, f.play);
    f.holdNext();
    voice.speak("First");
    voice.speak("Second");
    f.release();
    await tick();
    await tick();
    expect(f.played).toHaveLength(1);
    voice.stop();
    expect(f.stopped()).toBeGreaterThan(0);
  });

  it("stays quiet when the server can't say it", async () => {
    const f = fakes(null);
    new TwiVoice(f.say, f.play).speak("Yoo");
    await tick();
    expect(f.played).toEqual([]);
  });
});

describe("AppVoice", () => {
  /** A phone with an English voice only (most phones). */
  class EnglishPhone extends BrowserVoice {
    said: string[] = [];
    override get available() { return true; }
    override speak(text: string) { this.said.push(`en:${text}`); }
    override canSpeak(language: "en" | "tw"): boolean { return language === "en"; }
    override speakIn(text: string, language: "en" | "tw") { if (language !== "en") return false; this.said.push(`en:${text}`); return true; }
    override stop() {}
  }
  /** A phone with no English voice listed (the server's English voice is used; the phone is the last try). */
  class NoEnglishPhone extends EnglishPhone {
    override canSpeak(): boolean { return false; }
  }

  it("speaks Twi with Khaya's voice only when the server has it on, never with an English voice", async () => {
    const f = fakes();
    const phone = new EnglishPhone();
    const voice = new AppVoice(phone, new TwiVoice(f.say, f.play));
    expect(voice.canSpeak("tw")).toBe(false);
    expect(voice.speakIn("Akwaaba", "tw")).toBe(false);
    voice.twiOn = true;
    expect(voice.canSpeak("tw")).toBe(true);
    expect(voice.speakIn("Akwaaba", "tw")).toBe(true);
    await tick();
    expect(f.asked).toEqual(["Akwaaba"]);
    voice.speak("Welcome");
    expect(phone.said).toEqual(["en:Welcome"]);
  });

  it("speaks English with the phone's own voice, even when the server's English voice is on", async () => {
    const english = fakes({ audio: "UklG", type: "audio/wav" });
    const phone = new EnglishPhone();
    const voice = new AppVoice(phone, new TwiVoice(fakes().say, fakes().play), new TwiVoice(english.say, english.play, "eng"));
    voice.englishOn = true;
    expect(voice.speakIn("Welcome", "en")).toBe(true);
    await tick();
    expect(phone.said).toEqual(["en:Welcome"]);
    expect(english.asked).toEqual([]);
  });

  it("uses the Ghanaian English voice only on a phone with no English voice", async () => {
    const twi = fakes();
    const english = fakes({ audio: "UklG", type: "audio/wav" });
    const phone = new NoEnglishPhone();
    const voice = new AppVoice(phone, new TwiVoice(twi.say, twi.play), new TwiVoice(english.say, english.play, "eng"));
    voice.englishOn = true;
    expect(voice.speakIn("You have 1,250 cedis.", "en")).toBe(true);
    await tick();
    // English amounts are already words (sayMoney); the Twi wording is not applied.
    expect(english.asked).toEqual(["You have 1,250 cedis."]);
    expect(english.played).toEqual(["data:audio/wav;base64,UklG"]);
    expect(phone.said).toEqual([]);
    expect(twi.asked).toEqual([]);
  });

  it("falls back to the phone's voice when the Ghanaian English voice fails", async () => {
    const english = fakes(null);
    const phone = new NoEnglishPhone();
    const voice = new AppVoice(phone, new TwiVoice(fakes().say, fakes().play), new TwiVoice(english.say, english.play, "eng"));
    voice.englishOn = true;
    voice.speak("Welcome");
    await tick();
    expect(english.asked).toEqual(["Welcome"]);
    expect(phone.said).toEqual(["en:Welcome"]);
  });

  it("doesn't fall back for a sentence that was replaced by a newer one", async () => {
    const english = fakes(null);
    english.holdNext();
    const phone = new NoEnglishPhone();
    const voice = new AppVoice(phone, new TwiVoice(fakes().say, fakes().play), new TwiVoice(english.say, english.play, "eng"));
    voice.englishOn = true;
    voice.speak("First");
    voice.stop();
    english.release();
    await tick();
    expect(phone.said).toEqual([]);
  });
});

describe("spoken Twi replies", () => {
  const balances = { kind: "balances", lines: [{ name: "MTN MoMo", available: 125000 }], total: 125000 } as never;
  it("are said only with a Twi voice, and never say hidden balances", () => {
    expect(spokenReply(balances, { language: "tw", hideBalances: false })).toBeNull();
    expect(spokenReply(balances, { language: "tw", hideBalances: false, twi: true })).toBe("MTN MoMo: GH₵1,250.00.");
    expect(spokenReply(balances, { language: "tw", hideBalances: true, twi: true })).toBe("Wo sika wɔ screen no so.");
  });
});

describe("serverSay", () => {
  it("posts the sentence as JSON and returns the clip, or null on any failure", async () => {
    let body = "";
    const ok = (async (_url: string, init: RequestInit) => ((body = String(init.body)), new Response(JSON.stringify({ audio: "SUQz", type: "audio/mpeg" })))) as unknown as typeof fetch;
    expect(await serverSay("/api", ok)("Yoo", "twi")).toEqual({ audio: "SUQz", type: "audio/mpeg" });
    expect(JSON.parse(body)).toEqual({ text: "Yoo", language: "twi" });
    const busy = (async () => new Response(JSON.stringify({ error: "too_many_requests" }), { status: 429 })) as unknown as typeof fetch;
    expect(await serverSay("/api", busy)("Yoo", "twi")).toBeNull();
    const offline = (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(await serverSay("/api", offline)("Yoo", "twi")).toBeNull();
  });
});
