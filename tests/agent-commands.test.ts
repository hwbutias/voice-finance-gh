import { describe, expect, it } from "vitest";
import { networkOfNumber, parseAgentCommand } from "../src/agent-commands.js";

describe("agent commands (PRD §19.1)", () => {
  it("the PRD's six examples", () => {
    expect(parseAgentCommand("Deposit 500 cedis into 024 412 3456")).toEqual({ kind: "cash", direction: "cash_in", amount: 50_000, phone: "0244123456", network: "mtn", networkGuessed: true });
    expect(parseAgentCommand("Withdraw 200 cedis for this customer")).toEqual({ kind: "cash", direction: "cash_out", amount: 20_000, phone: null, network: null, networkGuessed: false });
    expect(parseAgentCommand("How much MTN float do I have?")).toEqual({ kind: "float", network: "mtn" });
    expect(parseAgentCommand("How much have I earned today?")).toEqual({ kind: "earnings" });
    expect(parseAgentCommand("Reconcile today's transactions")).toEqual({ kind: "reconcile" });
    expect(parseAgentCommand("Alert me when my Telecel float reaches 500 cedis")).toEqual({ kind: "alert", network: "telecel", threshold: 50_000 });
  });
  it("a named network wins over the number's prefix; the number is never the amount", () => {
    expect(parseAgentCommand("Cash out GH₵1,200 on Telecel for 0244123456")).toMatchObject({ direction: "cash_out", amount: 120_000, network: "telecel", networkGuessed: false });
    expect(parseAgentCommand("deposit into 0244123456")).toMatchObject({ amount: null, phone: "0244123456" });
  });
  it("all networks, Twi words, and what it doesn't know", () => {
    expect(parseAgentCommand("What's my float?")).toEqual({ kind: "float", network: null });
    expect(parseAgentCommand("MTN float sɛn na mewɔ?")).toEqual({ kind: "float", network: "mtn" });
    expect(parseAgentCommand("Ɛnnɛ manya sɛn?")).toEqual({ kind: "earnings" });
    expect(parseAgentCommand("Yi sika 50 ma 0201234567")).toMatchObject({ kind: "cash", direction: "cash_out", network: "telecel" });
    expect(parseAgentCommand("Alert me about float")).toEqual({ kind: "alert", network: null, threshold: null });
    expect(parseAgentCommand("Sing me a song")).toEqual({ kind: "unknown" });
    expect(networkOfNumber("0261234567")).toBe("at");
    expect(networkOfNumber("0301234567")).toBeNull();
  });
});
