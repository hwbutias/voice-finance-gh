/** Spoken replies: English only, money said naturally, balances kept quiet when hidden. */
import { describe, expect, it } from "vitest";
import type { Pesewas } from "../../../src/money.js";
import type { AssistantMessage } from "./session";
import { sayMoney, spokenReply } from "./voice-out";

const p = (n: number) => n as Pesewas;

describe("sayMoney", () => {
  it("reads cedi amounts the way people say them", () => {
    expect(sayMoney("GH₵20.00")).toBe("20 cedis");
    expect(sayMoney("GH₵0.50")).toBe("50 pesewas");
    expect(sayMoney("GH₵12.05")).toBe("12 cedis 5 pesewas");
    expect(sayMoney("GH₵1.01")).toBe("1 cedi 1 pesewa");
    expect(sayMoney("GH₵1,250.00 and GH₵0.00")).toBe("1,250 cedis and 0 cedis");
  });
});

describe("spokenReply", () => {
  const confirm = { kind: "confirm_summary", amount: p(2000), fee: p(50), recipientName: "Kofi Asante", network: "MTN" } as const;
  const balances: AssistantMessage = { kind: "balances", lines: [{ name: "MTN MoMo", available: p(125_000) }, { name: "GCB Savings", available: p(300_000) }], total: p(425_000) };

  it("reads the confirmation in English", () => {
    expect(spokenReply(confirm, { language: "en", hideBalances: false })).toBe("Send 20 cedis to Kofi Asante on MTN? The fee is 50 pesewas.");
  });
  it("stays quiet in Twi (no Twi voice yet)", () => {
    expect(spokenReply(confirm, { language: "tw", hideBalances: false })).toBeNull();
  });
  it("reads balances, unless the user hid them", () => {
    expect(spokenReply(balances, { language: "en", hideBalances: false })).toBe("Your balances: MTN MoMo: 1,250 cedis, GCB Savings: 3,000 cedis. Total: 4,250 cedis.");
    expect(spokenReply(balances, { language: "en", hideBalances: true })).toBe("Your balances are on the screen.");
  });
});
