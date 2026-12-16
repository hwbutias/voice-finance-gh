/** The free keyword stand-in: a few patterns, no AI, and the same checks as a real AI. */
import { describe, expect, it } from "vitest";
import { checkProposal, checkRequests } from "../src/server/assistant.js";
import { createDemoInterpreter, interpretAllWithRules, interpretWithRules, splitRequests } from "../src/server/demo-interpreter.js";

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

describe("several requests and bills (PRD §10.4, BILL-001)", () => {
  const all = (text: string) => {
    const checked = checkRequests(interpretAllWithRules({ text, accounts }), ids);
    if (!checked.ok) throw new Error(checked.detail.join("; "));
    return checked.intents;
  };

  it("splits the PRD example into three requests, in order", () => {
    const [send, airtime, bill] = all("Send Ama 100 cedis, buy me 20 cedis airtime and pay my internet bill");
    expect(send).toMatchObject({ intent: "money_transfer", amountMinor: 10000, recipient: { name: "Ama" } });
    expect(airtime).toMatchObject({ intent: "airtime_purchase", amountMinor: 2000, recipient: { type: "self" }, language: "en" });
    expect(bill).toMatchObject({ intent: "bill_payment", amountMinor: null, recipient: { type: "biller", biller_name: "internet" } });
    expect(bill!.missingFields).toContain("recipient.customer_reference");
  });

  it("doesn't split where the next part has no action of its own", () => {
    expect(splitRequests("Send Ama and Kofi 20 cedis")).toEqual(["Send Ama and Kofi 20 cedis"]);
    expect(splitRequests("send 50 to Ama then check my balance")).toEqual(["send 50 to Ama", "check my balance"]);
  });

  it("airtime, data and bills with details", () => {
    expect(understand("Buy 10 cedis data for Kofi")).toMatchObject({ intent: "data_purchase", amountMinor: 1000, recipient: { type: "contact_name", name: "Kofi" } });
    expect(understand("top up 024 412 3456 with 5 cedis")).toMatchObject({ intent: "airtime_purchase", amountMinor: 500, recipient: { type: "phone_number" } });
    expect(understand("Pay ECG 50 cedis for meter 0123 4567 890 from my MTN")).toMatchObject({
      intent: "bill_payment",
      amountMinor: 5000,
      sourceAccountId: "mtn-momo-main",
      recipient: { type: "biller", biller_name: "ecg", customer_reference: "01234567890" },
    });
  });

  it("refuses more than three requests in one message", () => {
    const r = checkRequests(interpretAllWithRules({ text: "send Ama 1, send Kofi 2, send Yaw 3, send Esi 4", accounts }), ids);
    expect(r).toMatchObject({ ok: false, reason: "too_many" });
  });
});

describe("nicknames and recent recipients (REC-001)", () => {
  it("passes nicknames and 'the person I paid yesterday' to the app, which finds them on the device", () => {
    expect(understand("Send GH₵500 to my landlord")).toMatchObject({ amountMinor: 50000, recipient: { type: "contact_name", name: "landlord" } });
    expect(understand("Send 50 cedis to Mummy")).toMatchObject({ recipient: { type: "contact_name", name: "Mummy" } });
    expect(understand("Send 30 cedis to the person I paid yesterday")).toMatchObject({ amountMinor: 3000, recipient: { type: "contact_name", name: "the person I paid yesterday" } });
    expect(understand("send 20 to my last recipient")).toMatchObject({ recipient: { type: "contact_name", name: "my last recipient" } });
  });
});
