import { describe, expect, it } from "vitest";
import { parseAgentCommand } from "../../../src/agent-commands";
import { STRINGS } from "../i18n";
import { answerAgentCommand } from "./commands";
import { AgentStore } from "./store";

const t = STRINGS.en;
const ask = (store: AgentStore, words: string, discreet = false) => answerAgentCommand(parseAgentCommand(words), store, t, { discreet, now: new Date() });

describe("answering agent commands", () => {
  it("float and earnings from the agent's own records", async () => {
    const store = new AgentStore();
    const mtn = await ask(store, "How much MTN float do I have?");
    expect(mtn.text).toMatch(/^Your MTN float is GH₵[\d,]+\.\d\d\.$/);
    expect(mtn.speak).toMatch(/cedis/);
    expect((await ask(store, "What's my float?")).text).toMatch(/^Float: MTN .*Total GH₵/);
    expect((await ask(store, "How much have I earned today?")).text).toMatch(/earned GH₵|No confirmed transactions/);
  });

  it("discreet mode: shown, never spoken; numbers masked", async () => {
    const store = new AgentStore();
    expect((await ask(store, "How much MTN float do I have?", true)).speak).toBeNull();
    const cash = await ask(store, "Deposit 500 cedis into 024 412 3456", true);
    expect(cash.text).toContain("024 ••• 3456");
    expect(cash.speak).toBeNull();
  });

  it("cash only fills in the form; the number is never spoken", async () => {
    const store = new AgentStore();
    const before = store.getState().ledger.transactions.length;
    const cash = await ask(store, "Deposit 500 cedis into 024 412 3456");
    expect(cash.action).toEqual({ kind: "cash", prefill: { kind: "cash", direction: "cash_in", amount: 50_000, phone: "0244123456", network: "mtn", networkGuessed: true } });
    expect(cash.text).toContain("0244123456");
    expect(cash.speak).not.toMatch(/024|412|3456/);
    expect(store.getState().ledger.transactions.length).toBe(before);
    expect((await ask(store, "Reconcile today's transactions")).action).toEqual({ kind: "reconcile" });
  });

  it("sets a float alert, or asks for what's missing", async () => {
    const store = new AgentStore();
    expect((await ask(store, "Alert me when my MTN float reaches 750 cedis")).text).toBe("Done. I'll warn you when your MTN float is at or below GH₵750.00.");
    expect(store.getState().ledger.alerts).toContainEqual({ network: "mtn", threshold: 75_000 });
    expect((await ask(store, "Alert me about float")).text).toContain("Say the network and the amount");
    expect((await ask(store, "Sing me a song")).speak).toBeNull();
  });
});
