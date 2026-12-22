/** Spoken replies: English only, money said naturally, balances kept quiet when hidden. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pesewas } from "../../../src/money.js";
import type { AssistantMessage } from "./session";
import { canSayIn, sayIn, sayMoney, spokenReply, type SpeechOutput } from "./voice-out";

const p = (n: number) => n as Pesewas;

describe("sayMoney", () => {
  it("reads cedi amounts the way people say them", () => {
    expect(sayMoney("GH₵20.00")).toBe("20 Ghana cedis");
    expect(sayMoney("GH₵0.50")).toBe("50 pesewas");
    expect(sayMoney("GH₵12.05")).toBe("12 Ghana cedis 5 pesewas");
    expect(sayMoney("GH₵1.01")).toBe("1 Ghana cedi 1 pesewa");
    expect(sayMoney("GH₵1,250.00 and GH₵0.00")).toBe("1,250 Ghana cedis and 0 Ghana cedis");
  });

  it("puts the number first in MTN's own wording too, never 'Ghana cedis 200'", () => {
    expect(sayMoney("Transfer GHS200.00 to AMA MENSAH")).toBe("Transfer 200 Ghana cedis to AMA MENSAH");
    expect(sayMoney("Your balance is GHS 5.50")).toBe("Your balance is 5 Ghana cedis 50 pesewas");
    expect(sayMoney("GHC 20, GH¢1500, Ghc3.5, ₵12")).toBe("20 Ghana cedis, 1,500 Ghana cedis, 3 Ghana cedis 50 pesewas, 12 Ghana cedis");
    expect(sayMoney("Amount: 200.00 GHS. Fee 1.50 GHS")).toBe("Amount: 200 Ghana cedis. Fee 1 Ghana cedi 50 pesewas");
    expect(sayMoney("Send 200 cedis to 024 123 4567")).toBe("Send 200 Ghana cedis to 024 123 4567");
  });
});

describe("spokenReply", () => {
  const confirm = { kind: "confirm_summary", amount: p(2000), fee: p(50), recipientName: "Kofi Asante", network: "MTN" } as const;
  const balances: AssistantMessage = { kind: "balances", lines: [{ name: "MTN MoMo", available: p(125_000) }, { name: "GCB Savings", available: p(300_000) }], total: p(425_000) };

  it("reads the confirmation in English", () => {
    expect(spokenReply(confirm, { language: "en", hideBalances: false })).toBe("Send 20 Ghana cedis to Kofi Asante on MTN? The fee is 50 pesewas.");
  });
  it("stays quiet in Twi (no Twi voice yet)", () => {
    expect(spokenReply(confirm, { language: "tw", hideBalances: false })).toBeNull();
  });
  it("reads balances, unless the user hid them", () => {
    expect(spokenReply(balances, { language: "en", hideBalances: false })).toBe("Your balances: MTN MoMo: 1,250 Ghana cedis, GCB Savings: 3,000 Ghana cedis. Total: 4,250 Ghana cedis.");
    expect(spokenReply(balances, { language: "en", hideBalances: true })).toBe("Your balances are on the screen.");
  });
});

describe("sayIn (Insights, Business and Agent answers)", () => {
  const fake = (twi: boolean) => {
    const said: Array<[string, string]> = [];
    const voice: SpeechOutput = {
      available: true,
      speak: (text) => said.push(["en", text]),
      canSpeak: (language) => language === "en" || twi,
      speakIn: (text, language) => (said.push([language, text]), true),
      stop: () => {},
    };
    return { voice, said };
  };
  afterEach(() => vi.unstubAllGlobals());

  it("English: amounts as words, with the phone's voice", () => {
    const { voice, said } = fake(false);
    expect(sayIn(voice, "Sales GH₵1,250.00 · costs GH₵12.05", "en")).toBe(true);
    expect(said).toEqual([["en", "Sales 1,250 Ghana cedis, costs 12 Ghana cedis 5 pesewas"]]);
  });

  it("Twi: with the Twi voice, which reads the amounts itself", () => {
    const { voice, said } = fake(true);
    expect(canSayIn(voice, "tw")).toBe(true);
    expect(sayIn(voice, "Wo nsa aka GH₵20.00", "tw")).toBe(true);
    expect(said).toEqual([["tw", "Wo nsa aka GH₵20.00"]]);
  });

  it("Twi without a Twi voice: quiet, never read with an English voice", () => {
    const { voice, said } = fake(false);
    expect(canSayIn(voice, "tw")).toBe(false);
    expect(sayIn(voice, "Wo nsa aka GH₵20.00", "tw")).toBe(false);
    expect(said).toEqual([]);
  });

  it("quiet when spoken replies are muted", () => {
    vi.stubGlobal("localStorage", { getItem: () => "muted" });
    const { voice, said } = fake(true);
    expect(sayIn(voice, "Hello", "en")).toBe(false);
    expect(sayIn(voice, "Agoo", "tw")).toBe(false);
    expect(said).toEqual([]);
  });
});
