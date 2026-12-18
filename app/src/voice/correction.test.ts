/** Changing the amount while the confirmation card shows: typed or spoken, always re-quoted and re-confirmed. */
import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { amountIn, sessionAt, VoiceSession, yesOrNo, type AssistantMessage } from "./session";
import type { Heard, SpeechInput } from "./speech";

const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("amountIn", () => {
  it("finds one amount, ignoring phone numbers", () => {
    expect(amountIn("make it 150 cedis")).toBe(cedis(150));
    expect(amountIn("GH₵12.50 instead")).toBe(1250);
    expect(amountIn("1,000")).toBe(cedis(1000));
    expect(amountIn("send it to 0244123456 and make it 20")).toBe(cedis(20));
  });
  it("refuses unclear text", () => {
    for (const t of ["send it to Kofi instead", "between 20 and 30", "0", "10.555", ""]) expect(amountIn(t)).toBeNull();
  });
});

describe("VoiceSession.correct()", () => {
  it("re-quotes the new amount and needs a fresh confirmation", async () => {
    const s = await sessionAt("prepared");
    expect(s.getState().prepared?.amount).toBe(cedis(100));
    await s.correct("make it 150 cedis");
    const state = s.getState();
    expect(state.phase).toBe("prepared");
    expect(state.changed).toBe(true);
    expect(state.prepared).toMatchObject({ amount: cedis(150), recipientName: "Ama Mensah" });
    expect(last(s)).toEqual({ kind: "details_changed" });
    expect(state.messages.filter((m) => m.from === "user").at(-1)).toEqual({ from: "user", text: "make it 150 cedis" });
  });

  it("keeps the card when there is no usable amount, or it is the same", async () => {
    const s = await sessionAt("prepared");
    await s.correct("send it to Kofi instead");
    expect(last(s)).toEqual({ kind: "correction_unclear" });
    await s.correct("100 cedis");
    expect(last(s)).toEqual({ kind: "same_amount" });
    expect(s.getState()).toMatchObject({ phase: "prepared", changed: false, prepared: { amount: cedis(100) } });
  });

  it("never passes on a PIN, and only works while the card shows", async () => {
    const s = await sessionAt("prepared");
    await s.correct("my pin is 1234");
    expect(last(s)).toEqual({ kind: "secret_warning" });
    expect(s.getState().phase).toBe("prepared");
    const ready = new VoiceSession({ delay: async () => {} });
    await ready.correct("make it 150");
    expect(ready.getState().messages).toEqual([]);
  });
});

describe("spoken correction", () => {
  class Mic implements SpeechInput {
    available = true;
    pending: ((h: Heard) => void) | null = null;
    constructor(private next: Heard | "hold") {}
    listen(onPartial: (t: string) => void) {
      if (this.next === "hold") return new Promise<Heard>((r) => (this.pending = r));
      if (this.next.ok) onPartial(this.next.text);
      return Promise.resolve(this.next);
    }
    stop() {
      this.pending?.({ ok: false, error: "aborted" });
      this.pending = null;
    }
  }
  const assistant = { kind: async () => "demo_rules" as const, interpret: async () => ({ ok: false as const, error: "assistant_unavailable" as const }) };

  async function prepared(mic: Mic) {
    const s = new VoiceSession({ delay: async () => {}, speech: mic, assistant });
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    return s;
  }

  it("'make it 150 cedis' by voice re-quotes, keeping the card on screen while listening", async () => {
    const s = await prepared(new Mic({ ok: true, text: "make it 150 cedis", confidence: 0.9 }));
    await s.listen();
    expect(s.getState().prepared?.amount).toBe(cedis(150));
    expect(s.getState().changed).toBe(true);
  });

  it("Cancel while listening only stops listening: the payment stays", async () => {
    const mic = new Mic("hold");
    const s = await prepared(mic);
    const tx = s.getState().transaction;
    const running = s.listen();
    await Promise.resolve();
    expect(s.getState().phase).toBe("listening");
    expect(s.getState().prepared).not.toBeNull();
    s.cancel();
    await running;
    expect(s.getState().phase).toBe("prepared");
    expect(s.getState().transaction).toBe(tx);
    expect(last(s)?.kind).not.toBe("cancelled");
  });
});

describe("yes or no on the confirm card (typed or spoken)", () => {
  it("knows a short yes or no, in English and Twi, and nothing longer", () => {
    for (const t of ["yes", "Yes.", "yes please", "OK yes", "send it", "go ahead", "aane", "Yoo"]) expect(yesOrNo(t)).toBe("yes");
    for (const t of ["no", "No!", "cancel", "don't send it", "daabi", "gyae"]) expect(yesOrNo(t)).toBe("no");
    for (const t of ["yes send 100 to Kofi", "make it 150 cedis", "no, 50 cedis", "", "maybe"]) expect(yesOrNo(t)).toBeNull();
  });

  it("'yes' confirms and starts the approval on the phone, like tapping Send", async () => {
    const s = await sessionAt("prepared");
    await s.correct("yes");
    expect(s.getState().phase).toBe("authentication");
  });

  it("'no' cancels: nothing is sent", async () => {
    const s = await sessionAt("prepared");
    await s.correct("no");
    expect(s.getState().phase).not.toBe("authentication");
    expect(s.getState().phase).not.toBe("prepared");
    expect(s.getState().transaction?.status ?? "cancelled").not.toBe("authorised");
  });
});
