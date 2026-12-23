import { describe, expect, it } from "vitest";
import type { TextAnswer, TextAssistant } from "./assistant";
import { assistantText } from "../i18n";
import { smallTalk, soundsTwi } from "./smalltalk";
import { VoiceSession, joinFollowUp, type AssistantMessage } from "./session";

const draft = (overrides: Record<string, unknown> = {}) => ({
  intent: "money_transfer",
  language: "en",
  currency: "GHS",
  amount_minor: 2000,
  source_account_id: "telecel-cash-main",
  recipient: { type: "phone_number", e164: "+233558800487", national: "0558800487" },
  reference: null,
  missing_fields: [],
  requires_recipient_verification: true,
  requires_confirmation: true,
  requires_authentication: true,
  status: "draft",
  ...overrides,
});

/** Answers by the exact words asked; anything else is "didn't understand". */
class ByWords implements TextAssistant {
  asked: string[] = [];
  constructor(private readonly answers: Record<string, TextAnswer>) {}
  async kind() {
    return "demo_rules" as const;
  }
  async interpret(text: string): Promise<TextAnswer> {
    this.asked.push(text);
    return this.answers[text] ?? { ok: true, draft: draft({ intent: "help_request", amount_minor: null, recipient: null }) };
  }
}

const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("smallTalk()", () => {
  it("recognises everyday chat in English and Twi", () => {
    expect(smallTalk("Hi")).toBe("greeting");
    expect(smallTalk("Good morning!")).toBe("greeting");
    expect(smallTalk("maakye")).toBe("greeting");
    expect(smallTalk("How are you?")).toBe("how_are_you");
    expect(smallTalk("how far")).toBe("how_are_you");
    expect(smallTalk("wo ho te sɛn")).toBe("how_are_you");
    expect(smallTalk("Thank you so much")).toBe("thanks");
    expect(smallTalk("medaase")).toBe("thanks");
    expect(smallTalk("Who are you?")).toBe("identity");
    expect(smallTalk("are you a robot")).toBe("identity");
    expect(smallTalk("bye")).toBe("goodbye");
    expect(smallTalk("What can you do?")).toBe("capabilities");
    expect(smallTalk("you don't understand")).toBe("frustrated");
    expect(smallTalk("ok")).toBe("okay");
  });

  it("leaves requests to the assistant, even with a greeting in front", () => {
    expect(smallTalk("Hi, send Ama 20 cedis")).toBeNull();
    expect(smallTalk("thanks, now check my balance")).toBeNull();
    expect(smallTalk("send money")).toBeNull();
    expect(smallTalk("20")).toBeNull();
    expect(smallTalk("")).toBeNull();
  });

  it("answers in Twi when the words are Twi", () => {
    expect(soundsTwi("maakye")).toBe(true);
    expect(soundsTwi("medaase")).toBe(true);
    expect(soundsTwi("hello")).toBe(false);
  });

  it("every topic has an answer in both languages", () => {
    for (const topic of ["greeting", "how_are_you", "thanks", "identity", "goodbye", "capabilities", "frustrated", "okay"] as const) {
      expect(assistantText({ kind: "small_talk", topic }, "en")).not.toBe("");
      expect(assistantText({ kind: "small_talk", topic }, "tw")).not.toBe("");
    }
  });
});

describe("chatting with the assistant", () => {
  it("answers hello on the phone, without asking the assistant service", async () => {
    const assistant = new ByWords({});
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("Hello");
    expect(assistant.asked).toEqual([]);
    expect(last(voice)).toEqual({ kind: "small_talk", topic: "greeting" });
    expect(voice.getState().phase).toBe("ready");
    await voice.ask("maakye");
    expect(voice.getState().language).toBe("tw");
  });

  it("'What can you do?' lists what typing can do", async () => {
    const voice = new VoiceSession({ delay: async () => {}, assistant: new ByWords({}) });
    await voice.ask("What can you do?");
    expect(last(voice)).toEqual({ kind: "only_transfers", limited: false });
  });

  it("'send money', then 'Ama 20': the answer completes the request", async () => {
    const assistant = new ByWords({
      "send money": { ok: true, draft: draft({ amount_minor: null, recipient: null }) },
      "send Ama 20": { ok: true, draft: draft({ recipient: { type: "contact_name", name: "Ama" } }) },
    });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("send money");
    expect(last(voice)).toEqual({ kind: "need_details", missing: ["amount", "recipient"] });
    await voice.ask("Ama 20");
    expect(assistant.asked).toEqual(["send money", "Ama 20", "send Ama 20"]);
    // Two people called Ama on this phone: it asks which one, ready to send GH₵20.
    expect(voice.getState().phase).toBe("clarification");
  });

  it("asks for the amount, then takes a bare number", async () => {
    const assistant = new ByWords({
      "Send money to 0558800487": { ok: true, draft: draft({ amount_minor: null }) },
      "Send money to 0558800487 20": { ok: true, draft: draft() },
    });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("Send money to 0558800487");
    expect(last(voice)).toEqual({ kind: "need_details", missing: ["amount"] });
    await voice.ask("20");
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared).toMatchObject({ amount: 2000 });
  });

  it("a new, clear request after the question is taken as it is", async () => {
    const assistant = new ByWords({
      "send money": { ok: true, draft: draft({ amount_minor: null, recipient: null }) },
      "check my balance": { ok: true, draft: draft({ intent: "balance_enquiry", amount_minor: null, recipient: null, source_account_id: null }) },
    });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("send money");
    await voice.ask("check my balance");
    expect(assistant.asked).toEqual(["send money", "check my balance"]);
  });

  it("only the very next message can complete it", async () => {
    const assistant = new ByWords({ "send money": { ok: true, draft: draft({ amount_minor: null, recipient: null }) } });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("send money");
    await voice.ask("thanks");
    await voice.ask("Ama 20");
    expect(assistant.asked).toEqual(["send money", "Ama 20"]);
  });
});

describe("joinFollowUp()", () => {
  it("puts the answer where the gap was", () => {
    expect(joinFollowUp({ words: "send money", missing: ["amount", "recipient"] }, "20 cedis to Ama.")).toBe("send 20 cedis to Ama");
    expect(joinFollowUp({ words: "send 20 cedis", missing: ["recipient"] }, "to Kofi")).toBe("send 20 cedis to Kofi");
    expect(joinFollowUp({ words: "send 20 cedis", missing: ["recipient"] }, "024 123 4567")).toBe("send 20 cedis to 024 123 4567");
    expect(joinFollowUp({ words: "send money to Ama", missing: ["amount"] }, "50")).toBe("send money to Ama 50");
  });
});

describe("not the same words every time", () => {
  it("the first reply is the usual one; a repeat of the same kind is worded differently", async () => {
    const voice = new VoiceSession({ delay: async () => {}, assistant: new ByWords({}) });
    await voice.ask("hi");
    await voice.ask("hello");
    await voice.ask("hey");
    const replies = voice.getState().messages.flatMap((m) => (m.from === "assistant" ? [assistantText(m.message, "en", m.n)] : []));
    expect(replies[0]).toMatch(/^Hello! I'm here to help with your money/);
    expect(new Set(replies).size).toBe(3);
    // Twi keeps the one wording under review.
    expect(assistantText({ kind: "small_talk", topic: "greeting" }, "tw", 1)).toBe(assistantText({ kind: "small_talk", topic: "greeting" }, "tw", 0));
  });
});

describe("'send my sister 50': a relation, not a name", () => {
  it("asks who, then the answer completes the same send", async () => {
    const { LocalGateway } = await import("./gateway");
    const noAccounts = Object.assign(new LocalGateway(), { balances: async () => [] });
    const assistant = new ByWords({
      "abeg send my sister 50 cedis": { ok: true, draft: draft({ source_account_id: null, amount_minor: 5000, recipient: { type: "contact_name", name: "my sister" } }) },
      "abeg send 50 cedis to 024 412 3456": { ok: true, draft: draft({ source_account_id: null, amount_minor: 5000, recipient: { type: "phone_number", e164: "+233244123456", national: "0244123456" } }) },
    });
    const voice = new VoiceSession({ delay: async () => {}, assistant, gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"] });
    await voice.ask("abeg send my sister 50 cedis");
    expect(last(voice)).toEqual({ kind: "who_is", relation: "my sister" });
    expect(assistantText({ kind: "who_is", relation: "my sister" }, "en")).toBe("Who's your sister? Type their name as it's saved in your phone, or their number.");
    await voice.ask("024 412 3456");
    expect(assistant.asked.at(-1)).toBe("abeg send 50 cedis to 024 412 3456");
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { send: { amount: 5000, national: "0244123456" } } });
  });

  it("knows relation words, and takes them out of the sentence", async () => {
    const { isRelation, withoutRelation } = await import("./session");
    expect(isRelation("my sister")).toBe(true);
    expect(isRelation("landlord")).toBe(true);
    expect(isRelation("Ama")).toBe(false);
    expect(withoutRelation("abeg send my sister 50 cedis", "my sister")).toBe("abeg send 50 cedis");
    expect(withoutRelation("send 20 to my mum for food", "mum")).toBe("send 20 for food");
  });
});

describe("Twi in, Twi out", () => {
  it("a reply to Twi words is marked to be shown and said in Twi", async () => {
    const voice = new VoiceSession({ delay: async () => {}, assistant: new ByWords({}) });
    await voice.ask("maakye");
    const reply = voice.getState().messages.at(-1);
    expect(reply).toMatchObject({ from: "assistant", lang: "tw" });
    await voice.ask("hello");
    expect(voice.getState().messages.at(-1)).not.toHaveProperty("lang");
  });
});

describe("looksEnglish", () => {
  it("knows an English answer from a Twi reply, even one with no ɛ or ɔ", async () => {
    const { looksEnglish } = await import("./smalltalk");
    expect(looksEnglish("The capital of Ghana is Accra, and it is on the coast.")).toBe(true);
    expect(looksEnglish("I can't answer that right now. Tap Open the app and ask me there.")).toBe(true);
    expect(looksEnglish("Wo sika: AT Money: sidi 12. MTN MoMo: sidi 40. Ne nyinaa: sidi 52.")).toBe(false);
    expect(looksEnglish("Akawnt bɛn mu na memfi mfa sidi 50?")).toBe(false);
    expect(looksEnglish("Medaase")).toBe(false);
  });
});
