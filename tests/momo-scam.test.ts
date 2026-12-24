import { describe, expect, it } from "vitest";
import { asksIfReal, looksLikeScam, momoScamSigns } from "../src/momo-scam.js";

describe("is this 'money received' message real?", () => {
  it("a real-looking network message has no signs", () => {
    expect(momoScamSigns("Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Transaction ID: 51234567890.")).toEqual([]);
  });
  it("the 'sent by mistake' scam is caught", () => {
    const signs = momoScamSigns("You have received GHS 500.00 from KOFI. Please I sent it by mistake, send it back urgently. Call 0241234567");
    expect(signs).toEqual(expect.arrayContaining(["asks_send_back", "urgent", "no_transaction_id", "no_balance", "callback_number"]));
    expect(looksLikeScam(signs)).toBe(true);
  });
  it("a 'received' text with no ID and no balance is suspicious", () => {
    expect(looksLikeScam(momoScamSigns("You have received GHS 300.00 from MTN MOBILE MONEY."))).toBe(true);
  });
  it("hears the question", () => {
    expect(asksIfReal("Is this real? You have received GHS 500")).toBe(true);
    expect(asksIfReal("someone says he sent me money by mistake")).toBe(true);
    expect(asksIfReal("send Ama 20 cedis")).toBe(false);
  });
});
