import { describe, expect, it } from "vitest";
import type { TextAnswer, TextAssistant } from "./assistant";
import { assistantText } from "../i18n";
import { LocalGateway } from "./gateway";
import { USSD_BANKS, bankIn } from "./banks";
import { VoiceSession, type AssistantMessage } from "./session";

const draft = (overrides: Record<string, unknown> = {}) => ({
  intent: "money_transfer",
  language: "en",
  currency: "GHS",
  amount_minor: 20000,
  source_account_id: null,
  recipient: { type: "bank_account", bank_code: "eco", account_number: "1021300040506" },
  reference: null,
  missing_fields: [],
  requires_recipient_verification: true,
  requires_confirmation: true,
  requires_authentication: true,
  status: "draft",
  ...overrides,
});
class Always implements TextAssistant {
  constructor(private readonly answer: TextAnswer) {}
  async kind() {
    return "demo_rules" as const;
  }
  async interpret() {
    return this.answer;
  }
}
const noAccounts = Object.assign(new LocalGateway(), { balances: async () => [] });
function make(saved: string | null, answer: TextAnswer = { ok: true, draft: draft() }) {
  const store = { value: saved, get: () => store.value, set: (id: string) => void (store.value = id) };
  const voice = new VoiceSession({ delay: async () => {}, assistant: new Always(answer), gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"], myBank: store, momoNetwork: { get: () => "mtn", set: () => {} } });
  return { voice, store };
}
const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("banks with a USSD menu", () => {
  it("only codes the catalog allows: none not found, conflicting or suspended", () => {
    const ids = USSD_BANKS.map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining(["gcb", "eco", "absa", "stb", "nib", "ghanapay"]));
    expect(ids).not.toContain("scb");
    expect(ids).not.toContain("sg");
    expect(ids).not.toContain("umb");
    expect(ids).not.toContain("fiaseman");
    expect(USSD_BANKS.find((b) => b.id === "nib")?.code).toBe("*710#");
  });
  it("knows the names people say", () => {
    expect(bankIn("my GCB")?.id).toBe("gcb");
    expect(bankIn("Eco Bank")?.id).toBe("eco");
    expect(bankIn("first atlantic")?.id).toBe("fab");
    expect(bankIn("First Bank")?.id).toBe("fbn");
    expect(bankIn("hello")).toBeNull();
  });
});

describe("bank transfers through the person's own bank menu", () => {
  it("asks which bank once, then opens its code with the details to type", async () => {
    const { voice, store } = make(null);
    await voice.ask("Send 200 cedis to Ecobank account 1021300040506");
    expect(last(voice)).toEqual({ kind: "which_bank" });
    expect(voice.getState().bankQuestion).toBe(true);
    await voice.chooseBank("gcb");
    expect(store.value).toBe("gcb");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { code: "*422#", purpose: "bank_send", bank: { name: "GCB Bank", transfer: { toBank: "Ecobank Ghana", account: "1021300040506", amount: 20000 } } } });
    expect(assistantText(last(voice)!, "en")).toMatch(/GCB Bank's menu \(\*422#\).*Ecobank Ghana account 1021300040506/);
  });

  it("'from my Absa' picks the bank; a bank outside the schema's five is found by name", async () => {
    const { voice } = make(null, { ok: true, draft: draft({ recipient: { type: "bank_account", bank_code: null, account_number: "1021300040506" } }) });
    await voice.ask("Send 200 cedis from my Absa to Zenith account 1021300040506");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { code: "*895#", bank: { name: "Absa Bank Ghana", transfer: { toBank: "Zenith Bank" } } } });
  });

  it("a typed bank name answers the question", async () => {
    const { voice } = make(null);
    await voice.ask("Send 200 cedis to Ecobank account 1021300040506");
    await voice.ask("Stanbic");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { code: "*715#" } });
  });

  it("asks for what's missing instead of guessing", async () => {
    const { voice } = make("gcb", { ok: true, draft: draft({ recipient: { type: "bank_account", bank_code: "eco", account_number: null } }) });
    await voice.ask("Send 200 cedis to my Ecobank account");
    expect(last(voice)).toEqual({ kind: "need_details", missing: ["account_number"] });
  });

  it("'my GCB balance' opens the bank's menu", async () => {
    const { voice } = make(null, { ok: true, draft: draft({ intent: "balance_enquiry", amount_minor: null, recipient: null }) });
    await voice.ask("What is my GCB balance?");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { code: "*422#", purpose: "bank_balance" } });
  });
});
