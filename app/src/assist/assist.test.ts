import { describe, expect, it } from "vitest";
import type { ChatAnswer, TextAnswer, TextAssistant } from "../voice/assistant";
import { asksToOpenApp, draftSummary, handleWords } from "./assist";

class Fake implements TextAssistant {
  interpreted: string[] = [];
  chatted: string[] = [];
  constructor(private answer: TextAnswer, private reply: ChatAnswer | null = { reply: "Accra.", language: "en" }) {}
  async kind() {
    return "ai" as const;
  }
  async interpret(text: string) {
    this.interpreted.push(text);
    return this.answer;
  }
  async chat(text: string) {
    this.chatted.push(text);
    return this.reply;
  }
}
const draft = (intent: string, extra: Record<string, unknown> = {}): TextAnswer => ({ ok: true, draft: { intent, language: "en", ...extra } });

describe("pop-up assistant", () => {
  it("answers a question right there, with the AI", async () => {
    const a = new Fake(draft("help_request"));
    expect(await handleWords("What is the capital of Ghana?", a, [], null)).toEqual({ kind: "answer", text: "Accra.", language: "en" });
  });

  it("hands money to the full app, never sending anything itself", async () => {
    const a = new Fake(draft("money_transfer", { amount_minor: 2000, recipient: { type: "contact_name", name: "Ama" } }));
    expect(await handleWords("Send Ama 20 cedis", a, [], null)).toEqual({ kind: "handoff", words: "Send Ama 20 cedis", summary: "GH₵20.00 to Ama", language: "en" });
    expect(a.chatted).toEqual([]);
  });

  it("a balance or data request also goes to the app (it needs the network's menu)", async () => {
    expect((await handleWords("Me sika aka sɛn?", new Fake(draft("balance_enquiry")), [], null)).kind).toBe("handoff");
    expect((await handleWords("Buy data", new Fake(draft("data_purchase")), [], null)).kind).toBe("handoff");
  });

  it("never passes on a PIN, and warns instead", async () => {
    const a = new Fake(draft("help_request"));
    const out = await handleWords("my PIN is 1234", a, [], null);
    expect(out.kind).toBe("answer");
    expect(a.interpreted).toEqual([]);
    expect(a.chatted).toEqual([]);
  });

  it("chat and unclear sentences go to the AI; goodbye closes", async () => {
    expect((await handleWords("How are you?", new Fake(draft("help_request")), [], null)).kind).toBe("answer");
    const unclear = new Fake({ ok: false, error: "assistant_unclear" });
    expect(await handleWords("blue banana", unclear, [], null)).toMatchObject({ kind: "answer", text: "Accra." });
    expect(await handleWords("bye", new Fake(draft("help_request")), [], null)).toEqual({ kind: "close" });
  });

  it("says so plainly when the AI can't answer", async () => {
    const out = await handleWords("Ɛhe na Ghana ahenkuro wɔ?", new Fake(draft("help_request"), null), [], null);
    expect(out).toMatchObject({ kind: "answer", language: "tw" });
  });

  it("summarises a draft", () => {
    expect(draftSummary({ amount_minor: 550, recipient: { national: "024 412 3456" } })).toBe("GH₵5.50 to 024 412 3456");
    expect(draftSummary({ amount_minor: null, recipient: null })).toBeNull();
  });
});

describe("'open the app' in the pop-up", () => {
  it("opens the full app for the bare ask, in English, Pidgin and Twi", () => {
    for (const w of ["Open the app", "open the main app please", "Can you open Voice Finance", "take me to the app", "Abeg open the app", "Bue app no", "bue Voice Finance ma me"]) {
      expect(asksToOpenApp(w), w).toBe(true);
    }
  });
  it("leaves real requests alone", () => {
    for (const w of ["Open the app and send Ama 20 cedis", "Send 20 cedis to Ama", "What can the app do?", "open my MoMo menu"]) {
      expect(asksToOpenApp(w), w).toBe(false);
    }
  });
});
