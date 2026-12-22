/** Questions that aren't money actions get the AI's own answer, in the person's language. */
import { describe, expect, it } from "vitest";
import type { ChatAnswer, ChatTurn, TextAnswer, TextAssistant } from "./assistant";
import { VoiceSession, type AssistantMessage } from "./session";

const help = (language: string): TextAnswer => ({
  ok: true,
  draft: { intent: "help_request", language, currency: "GHS", amount_minor: null, source_account_id: null, recipient: null, reference: null, status: "draft" },
});

class Talker implements TextAssistant {
  chats: Array<{ text: string; history: readonly ChatTurn[]; language: string | undefined }> = [];
  constructor(private answer: TextAnswer, private reply: ChatAnswer | null) {}
  async kind() {
    return "ai" as const;
  }
  async interpret() {
    return this.answer;
  }
  async chat(text: string, history: readonly ChatTurn[], language?: "en" | "tw" | "mixed") {
    this.chats.push({ text, history, language });
    return this.reply;
  }
}

const last = (s: VoiceSession) => s.getState().messages.filter((m) => m.from === "assistant").at(-1) as { message: AssistantMessage; lang?: string } | undefined;

describe("assistant conversation", () => {
  it("answers a general question with the AI's reply, not the list of features", async () => {
    const assistant = new Talker(help("en"), { reply: "Accra is the capital of Ghana.", language: "en" });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("What is the capital of Ghana?");
    expect(last(voice)?.message).toEqual({ kind: "chat", text: "Accra is the capital of Ghana." });
    expect(assistant.chats[0]?.text).toBe("What is the capital of Ghana?");
  });

  it("a Twi answer is marked Twi, so the Twi voice says it", async () => {
    const assistant = new Talker(help("tw"), { reply: "Ɛyɛ, ma yɛnhyehyɛ wo sika ho.", language: "tw" });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("Boa me ma menkora sika");
    expect(last(voice)).toMatchObject({ message: { kind: "chat" }, lang: "tw" });
    expect(assistant.chats[0]?.language).toBe("tw");
  });

  it("sends the earlier turns so follow-up questions make sense", async () => {
    const assistant = new Talker(help("en"), { reply: "Sure.", language: "en" });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("What is susu?");
    await voice.ask("How do I start one?");
    expect(assistant.chats[1]?.history).toEqual([
      { from: "user", text: "What is susu?" },
      { from: "assistant", text: "Sure." },
    ]);
  });

  it("leaves money requests out of the history", async () => {
    const assistant = new Talker(help("en"), { reply: "Save a little each week.", language: "en" });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("cancel");
    await voice.ask("How can I save money?");
    expect(assistant.chats[0]?.history).toEqual([]);
  });

  it("an unclear sentence also gets an answer", async () => {
    const assistant = new Talker({ ok: false, error: "assistant_unclear" }, { reply: "I'm not sure what you mean. Could you say it another way?", language: "en" });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("blue banana");
    expect(last(voice)?.message.kind).toBe("chat");
  });

  it("falls back to the list of what it can do when the AI can't answer", async () => {
    const voice = new VoiceSession({ delay: async () => {}, assistant: new Talker(help("en"), null) });
    await voice.ask("What is the capital of Ghana?");
    expect(last(voice)?.message.kind).toBe("only_transfers");
  });
});
