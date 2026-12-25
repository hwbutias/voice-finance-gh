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
  it("questions about past money go to Insights; requests to send don't (INS-001)", () => {
    for (const q of ["How much did I send to my mother last month?", "How much have I spent on transport?", "Anything unusual?", "How am I doing this month?", "Sika sɛn na mede maa me maame bosome a atwam?"]) {
      expect(understand(q).intent).toBe("financial_summary");
    }
    expect(understand("Send my mother 300 cedis").intent).toBe("money_transfer");
    expect(understand("How much is in my GCB?").intent).toBe("balance_enquiry");
  });
  it("scams and account misuse go to the Safety screen (FRAUD-001)", () => {
    for (const q of ["I've been scammed", "I want to report a scam", "Someone is using my account", "Freeze my account", "My phone was stolen", "Wɔadaadaa me"]) {
      expect(understand(q).intent).toBe("fraud_report");
    }
    // A scam-sounding transfer is still a transfer: the payment check warns about it.
    expect(understand("Send back the 200 cedis Kofi sent to me by mistake to 055 880 0487").intent).toBe("money_transfer");
  });
  it("notices Twi and mixed language", () => {
    expect(understand("Mɛpɛ sɛ me sendi Ama 50 cedis").language).toBe("tw");
    expect(understand("Me pɛ sɛ me send Ama 50 cedis").language).toBe("mixed");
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

describe("bank accounts (REC-07)", () => {
  it("understands a bank and account number", () => {
    const p = interpretWithRules({ text: "Send 200 cedis to GCB account 1021300040506", accounts }) as any;
    expect(p).toMatchObject({ intent: "money_transfer", amount_cedis: "200", recipient: { type: "bank_account", bank_code: "gcb", account_number: "1021300040506" } });
    const later = interpretWithRules({ text: "Transfer 150 cedis to my Ecobank account 1441 0001 23456", accounts }) as any;
    expect(later).toMatchObject({ amount_cedis: "150", recipient: { bank_code: "eco", account_number: "1441000123456" } });
  });

  it("leaves missing parts for the app to ask about, and a bank after 'from' is the user's own account", () => {
    expect((interpretWithRules({ text: "Send 50 cedis to a bank account", accounts }) as any).recipient).toEqual({ type: "bank_account", bank_code: null, account_number: null });
    expect((interpretWithRules({ text: "Send 50 cedis to Stanbic Bank", accounts }) as any).recipient).toEqual({ type: "bank_account", bank_code: "stb", account_number: null });
    expect((interpretWithRules({ text: "Send 50 from my GCB to Ama", accounts }) as any).recipient).toEqual({ type: "contact_name", name: "Ama" });
  });
});

describe("cash with an agent (CASH-01)", () => {
  it("withdraw and deposit", () => {
    expect(understand("Withdraw 100 cedis")).toMatchObject({ intent: "cash_out", amountMinor: 10000, recipient: null });
    expect(understand("Cash out 50 cedis from my Telecel")).toMatchObject({ intent: "cash_out", amountMinor: 5000, sourceAccountId: "telecel-cash-main" });
    expect(understand("Deposit 50 cedis into my MTN")).toMatchObject({ intent: "cash_in", amountMinor: 5000, sourceAccountId: "mtn-momo-main", recipient: { type: "self" } });
    expect(splitRequests("Withdraw 100 cedis and buy me 5 cedis airtime")).toHaveLength(2);
  });
});

describe("drafting automation rules (PRD §18)", () => {
  const rule = (text: string) => understand(text);
  it("keep a limit, move the rest", () => {
    expect(rule("Keep only 1000 cedis in my MTN and move the rest to GCB")).toMatchObject({
      intent: "create_automation",
      amountMinor: null,
      recipient: null,
      rule: { kind: "balance_cap", sourceAccountId: "mtn-momo-main", destinationAccountId: "gcb-savings", keepMinor: 100_000, dailyLimitMinor: null },
      missingFields: [],
      status: "draft",
    });
  });
  it("'when it goes above', thousands separators and a daily limit", () => {
    expect(rule("When my MTN MoMo goes above GH₵1,000, move the extra to GCB").rule).toMatchObject({ sourceAccountId: "mtn-momo-main", destinationAccountId: "gcb-savings", keepMinor: 100_000 });
    expect(rule("When my MoMo goes above 500, send the extra to my GCB savings, up to 2000 a day").rule).toMatchObject({ keepMinor: 50_000, dailyLimitMinor: 200_000 });
    expect(rule("Keep 300 in Telecel and send the rest to GCB, daily limit 1,500").rule).toMatchObject({ sourceAccountId: "telecel-cash-main", keepMinor: 30_000, dailyLimitMinor: 150_000 });
  });
  it("is one request even with 'and send the rest'", () => {
    expect(splitRequests("Keep 300 in Telecel and send the rest to GCB")).toHaveLength(1);
  });
  it("leaves unsaid parts empty and lists them; an unlinked account is not guessed", () => {
    expect(rule("Set up a rule for my MTN")).toMatchObject({ rule: { sourceAccountId: "mtn-momo-main", destinationAccountId: null, keepMinor: null }, missingFields: ["rule.destination_account_id", "rule.keep_minor"] });
    expect(rule("Keep 300 in Telecel and send the rest to Ecobank").rule).toMatchObject({ sourceAccountId: "telecel-cash-main", destinationAccountId: null });
  });
  it("ordinary payments are not rules", () => {
    expect(understand("Transfer 20 from my MTN to Kofi")).toMatchObject({ intent: "money_transfer", rule: null });
    expect(understand("What's my balance?").intent).toBe("balance_enquiry");
  });
});

describe("asking for the lowest fee (ROUTE-001)", () => {
  it.each([
    ["Pay my electricity bill using whichever account charges the lowest fee", "bill_payment"],
    ["Send 300 cedis to 055 880 0487 from the cheapest account", "money_transfer"],
    ["Send Ama 50 cedis using whichever account is cheaper", "money_transfer"],
    ["Buy me 20 cedis airtime with the lowest fee", "airtime_purchase"],
    ["Fa sika 100 kɔma Ama, fa akawnt a ka a ɛsua koraa", "money_transfer"],
  ])("%s", (text, intent) => {
    expect(understand(text)).toMatchObject({ intent, sourceAccountId: null, sourcePreference: "cheapest" });
  });
  it("a named account wins; plain requests have no preference", () => {
    expect(understand("Send 300 cedis to 055 880 0487 from my GCB, the cheapest")).toMatchObject({ sourceAccountId: "gcb-savings", sourcePreference: null });
    expect(understand("Send Ama 20 cedis").sourcePreference).toBeNull();
  });
});

describe("existing rules by voice: pause, turn back on, stop all, change (PRD §18)", () => {
  it("pause a rule, with or without an account", () => {
    expect(understand("Pause my MTN rule")).toMatchObject({ intent: "pause_automation", ruleAction: "pause", sourceAccountId: "mtn-momo-main", rule: null });
    expect(understand("Stop my automation")).toMatchObject({ intent: "pause_automation", ruleAction: "pause", sourceAccountId: null });
    expect(understand("turn off the automatic transfers from Telecel")).toMatchObject({ ruleAction: "pause", sourceAccountId: "telecel-cash-main" });
  });
  it("turn a rule back on", () => {
    expect(understand("Turn my MTN rule back on")).toMatchObject({ intent: "pause_automation", ruleAction: "resume", sourceAccountId: "mtn-momo-main" });
    expect(understand("Resume my rules")).toMatchObject({ ruleAction: "resume", sourceAccountId: null });
  });
  it("stop every rule", () => {
    expect(understand("Stop all automatic transfers")).toMatchObject({ intent: "pause_automation", ruleAction: "stop_all", sourceAccountId: null });
    expect(understand("Pause all my rules now")).toMatchObject({ ruleAction: "stop_all" });
  });
  it("change a rule: only what was said, and the rule's account", () => {
    expect(understand("Change my MTN rule to keep 500")).toMatchObject({
      intent: "modify_automation",
      ruleAction: null,
      rule: { sourceAccountId: "mtn-momo-main", destinationAccountId: null, keepMinor: 50_000, dailyLimitMinor: null },
      missingFields: [],
    });
  });
  it("Twi drafts (unreviewed): gyae mmara, san sɔ", () => {
    expect(understand("Gyae me MTN mmara no")).toMatchObject({ intent: "pause_automation", ruleAction: "pause", sourceAccountId: "mtn-momo-main" });
    expect(understand("San sɔ me mmara no")).toMatchObject({ ruleAction: "resume" });
  });
  it("is one request; new rules, payments and 'pause sending' are unchanged", () => {
    expect(splitRequests("Pause my MTN rule and my Telecel rule")).toHaveLength(1);
    expect(understand("Set up a rule for my MTN").intent).toBe("create_automation");
    expect(understand("Keep only 1000 cedis in my MTN and move the rest to GCB").intent).toBe("create_automation");
    expect(understand("Send Ama 20 cedis").intent).toBe("money_transfer");
    expect(understand("Pause sending money").intent).toBe("fraud_report");
  });
  it("a rule action is refused on any other intent", () => {
    const p = { ...(interpretWithRules({ text: "Send Ama 20 cedis", accounts }) as object), rule_action: "pause" };
    expect(checkProposal(p, ids).ok).toBe(false);
  });
});

describe("decision 5: free rules, improved (wording not in the test kit)", () => {
  it("cancel, only when that is all the message says", () => {
    for (const text of ["cancel", "Never mind", "stop it please", "Don't send it", "Gyae"]) expect(understand(text).intent).toBe("cancel_action");
    expect(understand("Cancel my MTN rule").intent).not.toBe("cancel_action");
    expect(understand("Stop all automatic transfers").intent).toBe("pause_automation");
    expect(understand("Send Ama 20 cedis, never mind the airtime").intent).not.toBe("cancel_action");
  });
  it("wrong transfers and money back are disputes; scams stay scam reports", () => {
    for (const text of ["I paid the wrong person", "Please reverse the transfer", "I want my money back", "Mede sika kɔɔ nɔma a ɛnyɛ mu mfomsoɔ mu"]) {
      expect(understand(text).intent).toBe("transaction_dispute");
    }
    expect(understand("I've been scammed, I want my money back").intent).toBe("fraud_report");
  });
  it("Twi number words next to cedis (unreviewed drafts)", () => {
    expect(understand("Fa cedis aduonum kɔma Kofi")).toMatchObject({ intent: "money_transfer", amountMinor: 5000 });
    expect(understand("Mepɛ sɛ mede aduonu ne enum cedis kɔma Ama")).toMatchObject({ amountMinor: 2500 });
    expect(understand("Tɔ airtime sidi du ma me")).toMatchObject({ intent: "airtime_purchase", amountMinor: 1000, recipient: { type: "self" } });
    // Without "cedis" next to it, a number word is not read as an amount.
    expect(understand("Mepɛ sɛ mesoma Ama du")).toMatchObject({ amountMinor: null });
  });
  it("tua (pay) and soma (send) in mixed sentences", () => {
    expect(understand("Tua my water bill 45 cedis")).toMatchObject({ intent: "bill_payment", amountMinor: 4500 });
    expect(understand("soma Yaw 15 cedis please")).toMatchObject({ intent: "money_transfer", amountMinor: 1500, recipient: { type: "contact_name", name: "Yaw" } });
  });
});

describe("a transfer's reference", () => {
  it("is read from the end of the request, and never from who it's for or an amount", async () => {
    const { paymentReference, interpretWithRules } = await import("../src/server/demo-interpreter.js");
    expect(paymentReference("Send 50 cedis to Ama for food")).toBe("Food");
    expect(paymentReference("send 20 cedis to Kofi reference transport")).toBe("Transport");
    expect(paymentReference("Send 2 cedis to 0244001250 for school fees.")).toBe("School fees");
    expect(paymentReference("Send 5 cedis to 0244123456")).toBeNull();
    expect(paymentReference("Send 5 cedis to Ama for me")).toBeNull();
    expect(paymentReference("send money to Ama for twenty cedis")).toBeNull();
    expect(paymentReference("Send 5 cedis to Ama ref 123456")).toBeNull();
    expect(interpretWithRules({ text: "Send 50 cedis to Ama for food", accounts: [] })).toMatchObject({ intent: "money_transfer", recipient: { type: "contact_name", name: "Ama" }, reference: "Food" });
  });
});

describe("more ways of asking to send", () => {
  it("give, dash and momo someone", () => {
    expect(understand("Give Ama 20 cedis")).toMatchObject({ intent: "money_transfer", amountMinor: 2000, recipient: { name: "Ama" } });
    expect(understand("dash Kofi 10")).toMatchObject({ intent: "money_transfer", amountMinor: 1000, recipient: { name: "Kofi" } });
    expect(understand("momo Yaw 15")).toMatchObject({ intent: "money_transfer", amountMinor: 1500, recipient: { name: "Yaw" } });
  });
  it("polite and indirect requests", () => {
    expect(understand("Can you send 30 cedis to Esi?")).toMatchObject({ intent: "money_transfer", amountMinor: 3000, recipient: { name: "Esi" } });
    expect(understand("I want to transfer money")).toMatchObject({ intent: "money_transfer", amountMinor: null, recipient: null });
    expect(understand("help me send 5 cedis to 024 412 3456")).toMatchObject({ amountMinor: 500, recipient: { type: "phone_number" } });
  });
  it("the follow-up sentences the app builds are understood", () => {
    expect(understand("send Ama 20")).toMatchObject({ amountMinor: 2000, recipient: { name: "Ama" } });
    expect(understand("send money to Ama 50")).toMatchObject({ amountMinor: 5000, recipient: { name: "Ama" } });
    expect(understand("send 20 cedis to 024 412 3456")).toMatchObject({ amountMinor: 2000, recipient: { type: "phone_number" } });
  });
  it("balance and airtime still win over 'give'", () => {
    expect(understand("give me my balance").intent).toBe("balance_enquiry");
  });
});

describe("Twi and mixed Twi-English", () => {
  it("'fa … ma', 'mede … rekɔ ama': a send", () => {
    expect(understand("Fa 20 cedis ma Ama")).toMatchObject({ intent: "money_transfer", amountMinor: 2000, recipient: { name: "Ama" }, language: "tw" });
    expect(understand("Mede sidi 30 rekɔ ama Kofi")).toMatchObject({ intent: "money_transfer", amountMinor: 3000, recipient: { name: "Kofi" } });
    expect(understand("Me pɛ sɛ me send 20 cedis kɔma Ama")).toMatchObject({ intent: "money_transfer", amountMinor: 2000, language: "mixed" });
  });
  it("balance and cash in Twi", () => {
    expect(understand("Me sika aka sɛn?").intent).toBe("balance_enquiry");
    expect(understand("Me momo balance yɛ sɛn").intent).toBe("balance_enquiry");
    expect(understand("Mepɛ sɛ meyi sika sidi 200")).toMatchObject({ intent: "cash_out", amountMinor: 20000 });
  });
  it("'Tɔ credit ma me' stays airtime for me", () => {
    expect(understand("Tɔ credit sidi 5 ma me")).toMatchObject({ intent: "airtime_purchase", amountMinor: 500, recipient: { type: "self" } });
  });
});

describe("data bundles named by size", () => {
  it("never takes the bundle size for cedis", () => {
    const r = interpretWithRules({ text: "buy 1GB data", accounts: [] }) as { intent: string; amount_cedis: string | null };
    expect(r.intent).toBe("data_purchase");
    expect(r.amount_cedis).toBeNull();
    expect((interpretWithRules({ text: "buy 500MB data for 5 cedis", accounts: [] }) as { amount_cedis: string | null }).amount_cedis).toBe("5");
  });
});

describe("found in a full sweep of everyday phrases", () => {
  it("'send my sister 50' names a relation, so the app asks who", () => {
    expect((interpretWithRules({ text: "I beg send my sister 50", accounts: [] }) as { recipient: unknown }).recipient).toEqual({ type: "contact_name", name: "sister" });
  });
  it("the PRD's spending questions are spending questions", () => {
    for (const t of ["What did I spend the most on?", "Show me my transactions this month", "Where does my money go?"]) expect((interpretWithRules({ text: t, accounts: [] }) as { intent: string }).intent).toBe("financial_summary");
  });
});
