/** Saved, favourite and recent recipients in the conversation (PRD REC-001). */
import { describe, expect, it } from "vitest";
import { RecipientBook } from "../recipients/book";
import type { TextAnswer, TextAssistant } from "./assistant";
import { VoiceSession, type AssistantMessage } from "./session";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const draft = (recipient: Record<string, unknown>, amount = 5000) => ({
  intent: "money_transfer",
  language: "en",
  currency: "GHS",
  amount_minor: amount,
  source_account_id: "telecel-cash-main",
  recipient,
  reference: null,
  status: "draft",
});
class Fake implements TextAssistant {
  next: TextAnswer = { ok: false, error: "assistant_unclear" };
  async kind() {
    return "demo_rules" as const;
  }
  async interpret() {
    return this.next;
  }
}
const setup = (options: { contactsAllowed?: boolean; now?: () => Date } = {}) => {
  const assistant = new Fake();
  const book = new RecipientBook(memory(), options.now);
  const voice = new VoiceSession({ delay: async () => {}, assistant, recipients: book, contactsAllowed: options.contactsAllowed ?? true });
  const ask = async (recipient: Record<string, unknown>) => {
    assistant.next = { ok: true, draft: draft(recipient) };
    voice.reset();
    await voice.ask("request");
  };
  const pay = async () => {
    await voice.confirm();
    await voice.approve();
  };
  const last = (): AssistantMessage | undefined => {
    const m = voice.getState().messages.filter((x) => x.from === "assistant").at(-1);
    return m?.from === "assistant" ? m.message : undefined;
  };
  return { voice, book, ask, pay, last };
};
const AMA = { phoneE164: "+233558800487", national: "0558800487", registeredName: "Ama Mensah", network: "MTN" };

describe("recipients in the conversation", () => {
  it("'Send 50 to Mummy': a saved nickname goes straight to the verified card", async () => {
    const { voice, book, ask } = setup();
    book.save({ ...AMA, nickname: "Mummy" });
    await ask({ type: "contact_name", name: "Mummy" });
    expect(voice.getState()).toMatchObject({ phase: "prepared", prepared: { recipientName: "Ama Mensah", recipientMasked: "055 ••• 0487", expectedName: null } });
  });

  it("'my landlord' works even with contacts off, because saved recipients are the app's own list", async () => {
    const { voice, book, ask } = setup({ contactsAllowed: false });
    book.save({ ...AMA, nickname: "Landlord" });
    await ask({ type: "contact_name", name: "my landlord" });
    expect(voice.getState().phase).toBe("prepared");
    await ask({ type: "contact_name", name: "Kofi" });
    expect(voice.getState().phase).toBe("ready"); // contacts off: asks for a number instead
  });

  it("warns when the registered name differs from the contact's name (REC-08)", async () => {
    const { voice, ask, last } = setup();
    await ask({ type: "contact_name", name: "Yaw" });
    expect(voice.getState().prepared).toMatchObject({ recipientName: "Kwabena Ofori", expectedName: "Yaw Darko" });
    expect(last()).toMatchObject({ kind: "name_mismatch", expected: "Yaw Darko", registered: "Kwabena Ofori" });
  });

  it("remembers who was paid, offers to save them, and 'the last person I paid' finds them", async () => {
    const { voice, book, ask, pay, last } = setup();
    await ask({ type: "contact_name", name: "the last person I paid" });
    expect(last()).toEqual({ kind: "no_recent", yesterday: false });

    await ask({ type: "phone_number", e164: "+233558800487", national: "0558800487" });
    await pay();
    expect(voice.getState()).toMatchObject({ phase: "success", saveOffer: { name: "Ama Mensah", masked: "055 ••• 0487", saved: false } });
    expect(voice.saveRecipient("Auntie")).toBeNull();
    expect(voice.getState().saveOffer?.saved).toBe(true);
    expect(book.byNickname("auntie")?.registeredName).toBe("Ama Mensah");

    await ask({ type: "contact_name", name: "the last person I paid" });
    expect(voice.getState()).toMatchObject({ phase: "prepared", prepared: { recipientName: "Ama Mensah" } });
    // Already saved: no offer next time.
    await pay();
    expect(voice.getState().saveOffer).toBeNull();
  });

  it("'the person I paid yesterday': asks which one when there were several", async () => {
    let now = new Date("2026-12-15T10:00:00Z");
    const { voice, book, ask } = setup({ now: () => now });
    book.recordPayment(AMA);
    book.recordPayment({ phoneE164: "+233241112233", national: "0241112233", registeredName: "Kofi Asante", network: "MTN" });
    now = new Date("2026-12-16T10:00:00Z");
    await ask({ type: "contact_name", name: "the person I paid yesterday" });
    expect(voice.getState().phase).toBe("clarification");
    expect(voice.getState().options.map((o) => o.name)).toEqual(["Kofi Asante", "Ama Mensah"]);
    await voice.chooseRecipient(voice.getState().options[1]!.contactId);
    expect(voice.getState().prepared?.recipientName).toBe("Ama Mensah");
  });

  it("a saved recipient and a contact with the same number are offered once", async () => {
    const { voice, book, ask } = setup();
    book.save({ ...AMA, nickname: "Sis" });
    await ask({ type: "contact_name", name: "Ama" });
    expect(voice.getState().options.map((o) => o.name)).toEqual(["Sis (Ama Mensah)", "Ama Boateng"]);
  });
});

describe("bank accounts (REC-07)", () => {
  it("checks the account holder's name with the bank, then the same confirm and approve steps", async () => {
    const { voice, ask, pay, book } = setup();
    await ask({ type: "bank_account", bank_code: "gcb", account_number: "1021300040506" });
    expect(voice.getState()).toMatchObject({ phase: "prepared", prepared: { recipientName: "Kwame Boateng", recipientMasked: "••• 0506", network: "GCB Bank" } });
    await voice.changeAmount(7500 as never, "Make it 75");
    expect(voice.getState().prepared).toMatchObject({ amount: 7500, recipientMasked: "••• 0506" });
    await pay();
    expect(voice.getState().phase).toBe("success");
    // Offered for saving with the holder's name the bank gave; never in the phone-number recents.
    expect(voice.getState().saveOffer).toEqual({ name: "Kwame Boateng", masked: "GCB Bank ••• 0506", saved: false });
    expect(book.recent()).toEqual([]);
  });

  it("saves the account as 'Rent', then 'send 300 to my rent' pays it, with the bank naming the holder again", async () => {
    const { voice, ask, pay, book } = setup({ contactsAllowed: false });
    await ask({ type: "bank_account", bank_code: "gcb", account_number: "1021300040506" });
    await pay();
    expect(voice.saveRecipient("Rent")).toBeNull();
    expect(voice.getState().saveOffer?.saved).toBe(true);
    expect(book.banks()).toMatchObject([{ bankCode: "gcb", accountNumber: "1021300040506", registeredName: "Kwame Boateng", nickname: "Rent" }]);

    await ask({ type: "contact_name", name: "my rent account" });
    expect(voice.getState()).toMatchObject({ phase: "prepared", prepared: { recipientName: "Kwame Boateng", recipientMasked: "••• 0506", network: "GCB Bank", expectedName: null } });
    await pay();
    expect(voice.getState().saveOffer).toBeNull(); // already saved
  });

  it("a nickname can't name both a person and a bank account", async () => {
    const { voice, ask, pay, book } = setup();
    book.save({ ...AMA, nickname: "Landlord" });
    await ask({ type: "bank_account", bank_code: "gcb", account_number: "1021300040506" });
    await pay();
    expect(voice.saveRecipient("my landlord")).toBe("nickname_taken");
    expect(book.banks()).toEqual([]);
  });

  it("asks for a missing bank or account number instead of guessing; an unknown account fails safely", async () => {
    const { voice, ask, last } = setup();
    await ask({ type: "bank_account", bank_code: null, account_number: "1021300040506" });
    expect(last()).toEqual({ kind: "need_details", missing: ["bank"] });
    await ask({ type: "bank_account", bank_code: "stb", account_number: null });
    expect(last()).toEqual({ kind: "need_details", missing: ["account_number"] });
    await ask({ type: "bank_account", bank_code: "eco", account_number: "9999999999" });
    expect(voice.getState()).toMatchObject({ phase: "failure", result: { reason: "recipient_not_found" } });
  });
});
