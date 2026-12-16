/** The free keyword stand-in: a few patterns, no AI, and the same checks as a real AI. */
import { describe, expect, it } from "vitest";
import { checkProposal } from "../src/server/assistant.js";
import { createDemoInterpreter, interpretWithRules } from "../src/server/demo-interpreter.js";

const accounts = [
  { id: "mtn-momo-main", name: "MTN MoMo", kind: "mobile_money" },
  { id: "telecel-cash-main", name: "Telecel Cash", kind: "mobile_money" },
  { id: "gcb-savings", name: "GCB Savings", kind: "bank" },
];
const ids = accounts.map((a) => a.id);
const understand = (text: string) => {
  const checked = checkProposal(interpretWithRules({ text, accounts }), ids);
  if (!checked.ok) throw new Error(checked.detail.join("; "));
  return checked.intent;
};

describe("demo keyword rules", () => {
  it("Send Ama 20 cedis", () => {
    expect(understand("Send Ama 20 cedis")).toMatchObject({ intent: "money_transfer", amountMinor: 2000, recipient: { type: "contact_name", name: "Ama" }, language: "en" });
  });
  it("Send 50 to a phone number (the number is not the amount)", () => {
    expect(understand("Send 50 to 024 412 3456")).toMatchObject({ amountMinor: 5000, recipient: { type: "phone_number", e164: "+233244123456" } });
    expect(understand("send GH₵12.50 to 0558800487")).toMatchObject({ amountMinor: 1250 });
  });
  it("Transfer 20 from my MTN to Kofi", () => {
    expect(understand("Transfer 20 from my MTN to Kofi")).toMatchObject({ amountMinor: 2000, sourceAccountId: "mtn-momo-main", recipient: { name: "Kofi" } });
  });
  it("leaves out what was not said", () => {
    const i = understand("send money to Ama");
    expect([i.amountMinor, i.recipient]).toEqual([null, { type: "contact_name", name: "Ama" }]);
    expect(understand("send 20 cedis").recipient).toBeNull();
  });
  it("balance questions, with or without an account", () => {
    expect(understand("What's my balance?")).toMatchObject({ intent: "balance_enquiry", sourceAccountId: null });
    expect(understand("How much is in my GCB?")).toMatchObject({ intent: "balance_enquiry", sourceAccountId: "gcb-savings" });
  });
  it("notices Twi and mixed language", () => {
    expect(understand("Mɛpɛ sɛ me sendi Ama 50 cedis").language).toBe("mixed");
    expect(understand("Me sika sɛn?")).toMatchObject({ intent: "balance_enquiry", language: "tw" });
  });
  it("anything else is a help request", () => {
    expect(understand("Tell me a joke").intent).toBe("help_request");
  });
  it("is labelled as the demo stand-in", async () => {
    const demo = createDemoInterpreter();
    expect(demo.kind).toBe("demo_rules");
    expect(await demo.interpret({ text: "Send Ama 20", accounts })).toMatchObject({ ok: true });
  });
});
