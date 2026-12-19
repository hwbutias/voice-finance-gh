/** The MTN menu codes, the dialer link and the requests only MTN's menus can answer. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { telLink, ussdCode, ussdShortcut } from "./ussd";

describe("ussd", () => {
  it("uses MTN MoMo's *170# for sending, balance and anything MoMo", () => {
    for (const p of ["send", "balance", "momo"] as const) expect(ussdCode(p)).toBe("*170#");
    expect(ussdCode("airtime_balance")).toBe("*124#");
    expect(ussdCode("data")).toBe("*138#");
    expect(ussdCode("mashup")).toBe("*567#");
  });

  it("writes # as %23 so the dialer gets the whole code", () => {
    expect(telLink("*170#")).toBe("tel:*170%23");
  });

  it("recognises airtime balance, Mashup and the MoMo menu in English and Twi, and nothing else", () => {
    expect(ussdShortcut("Check my airtime")).toBe("airtime_balance");
    expect(ussdShortcut("how much airtime do I have left")).toBe("airtime_balance");
    expect(ussdShortcut("What's my credit balance?")).toBe("airtime_balance");
    expect(ussdShortcut("Aka me credit sɛn?")).toBe("airtime_balance");
    expect(ussdShortcut("Hwɛ me credit dodoɔ")).toBe("airtime_balance");
    expect(ussdShortcut("buy mashup")).toBe("mashup");
    expect(ussdShortcut("open my momo menu")).toBe("momo");
    for (const other of ["Show my balance", "Send 20 cedis to 024 123 4567", "How much did I spend this week?", "buy airtime for 5 cedis"]) expect(ussdShortcut(other)).toBeNull();
  });
});

describe("iPhone detection (no automatic dialling there)", () => {
  const as = (userAgent: string, maxTouchPoints = 0) => vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
  afterEach(() => vi.unstubAllGlobals());
  it("iPhones and iPads, including iPads that say they're a Mac", async () => {
    const { onIphone } = await import("./ussd");
    as("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    expect(onIphone()).toBe(true);
    as("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5);
    expect(onIphone()).toBe(true);
    as("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0);
    expect(onIphone()).toBe(false);
    as("Mozilla/5.0 (Linux; Android 14; SM-A155F)");
    expect(onIphone()).toBe(false);
  });
});
