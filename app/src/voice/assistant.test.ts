/** Typed requests: the assistant's draft fills the usual confirmation card, and nothing more. */
import { describe, expect, it } from "vitest";
import { ApiClient } from "../api/client";
import { ApiTextAssistant, draftToRaw, type TextAnswer, type TextAssistant } from "./assistant";
import { assistantText } from "../i18n";
import { pesewas } from "../../../src/money";
import { VoiceSession, type AssistantMessage, type PhoneContactLookup } from "./session";
import { LocalGateway } from "./gateway";
import { LocalSafety } from "../safety/store";

/** A draft as the server returns it (POST /assistant/interpret). */
const draft = (overrides: Record<string, unknown> = {}) => ({
  intent: "money_transfer",
  language: "en",
  currency: "GHS",
  amount_minor: 2000,
  source_account_id: "telecel-cash-main",
  recipient: { type: "phone_number", e164: "+233558800487", national: "0558800487" },
  reference: null,
  missing_fields: ["source_account_id"],
  requires_recipient_verification: true,
  requires_confirmation: true,
  requires_authentication: true,
  status: "draft",
  ...overrides,
});

class Fake implements TextAssistant {
  asked: string[] = [];
  constructor(private answer: TextAnswer) {}
  async kind() {
    return "demo_rules" as const;
  }
  async interpret(text: string) {
    this.asked.push(text);
    return this.answer;
  }
}

const session = (answer: TextAnswer) => {
  const assistant = new Fake(answer);
  return { assistant, voice: new VoiceSession({ delay: async () => {}, assistant }) };
};

const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("VoiceSession.ask()", () => {
  it("fills the confirmation card from a typed request, and stops there", async () => {
    const { assistant, voice } = session({ ok: true, draft: draft() });
    await voice.ask("  Send 20 cedis to 055 880 0487 ");
    const state = voice.getState();
    expect(assistant.asked).toEqual(["Send 20 cedis to 055 880 0487"]);
    expect(state.messages[0]).toEqual({ from: "user", text: "Send 20 cedis to 055 880 0487" });
    expect(state.phase).toBe("prepared");
    expect(state.prepared).toMatchObject({ amount: 2000, recipientName: "Ama Mensah", network: "MTN" });
    // Nothing is confirmed or authorised until the user taps.
    expect(state.transaction?.status).not.toBe("authorised");
    expect(state.authorisation).toBeNull();
  });

  it("uses on-device contacts for a name, and asks which Ama", async () => {
    const { voice } = session({ ok: true, draft: draft({ recipient: { type: "contact_name", name: "Ama" } }) });
    await voice.ask("Send Ama 20 cedis");
    expect(voice.getState().phase).toBe("clarification");
    expect(voice.getState().options).toHaveLength(2);
  });

  it("asks for what is missing instead of guessing", async () => {
    const { voice } = session({ ok: true, draft: draft({ amount_minor: null }) });
    await voice.ask("Send money to 0558800487");
    expect(voice.getState().phase).toBe("ready");
    expect(last(voice)).toEqual({ kind: "need_details", missing: ["amount"] });
  });

  it("says what typing can do for now", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "own_account_transfer", recipient: { type: "own_account", account_id: "gcb-savings" } }) });
    await voice.ask("Move 50 cedis to my GCB");
    expect(last(voice)).toEqual({ kind: "only_transfers", limited: false });
    expect(voice.getState().phase).toBe("ready");
  });

  it("hands withdrawals and deposits over to the Cash screen (CASH-01)", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "cash_out", amount_minor: 5000, recipient: null }) });
    await voice.ask("Withdraw 50 cedis");
    expect(last(voice)).toEqual({ kind: "cash_handoff", item: { kind: "cash_out", amount: 5000, who: null, biller: null } });
    expect(voice.getState()).toMatchObject({ phase: "ready", cashHandoff: { kind: "cash_out", amount: 5000 }, handoff: null });
  });

  it("hands questions about past money over to Insights, with the words (INS-001)", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "financial_summary", amount_minor: null, recipient: null }) });
    await voice.ask("How much did I send to my mother last month?");
    expect(last(voice)).toEqual({ kind: "insights_handoff" });
    expect(voice.getState()).toMatchObject({ phase: "ready", insightsHandoff: { question: "How much did I send to my mother last month?" }, cashHandoff: null, transaction: null });
  });

  it("drafts an automation rule for review and never saves or switches it on (PRD §18.3)", async () => {
    const rule = { kind: "balance_cap", source_account_id: "mtn-momo-main", destination_account_id: "gcb-savings", keep_minor: 100_000, daily_limit_minor: null };
    const { voice } = session({ ok: true, draft: draft({ intent: "create_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    await voice.ask("Keep only 1000 cedis in my MTN and move the rest to GCB");
    const handoff = { sourceAccountId: "mtn-momo-main", sourceName: "MTN MoMo", destinationAccountId: "gcb-savings", destinationName: "GCB Savings", keep: pesewas(100_000), dailyLimit: null };
    expect(last(voice)).toEqual({ kind: "rule_handoff", rule: handoff });
    expect(voice.getState()).toMatchObject({ phase: "ready", ruleHandoff: handoff, cashHandoff: null, handoff: null, transaction: null });
    const text = assistantText({ kind: "rule_handoff", rule: handoff }, "en");
    expect(text).toContain("keep at most GH₵1,000.00 in MTN MoMo, move the extra to GCB Savings");
    expect(text).toContain("isn't saved or switched on");
  });

  it("pause / turn back on / stop all / change an existing rule: handed to the Automation screen, nothing changed here", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "pause_automation", amount_minor: null, recipient: null, source_account_id: "mtn-momo-main", rule_action: "pause" }) });
    await voice.ask("Pause my MTN rule");
    const control = { action: "pause", accountId: "mtn-momo-main", accountName: "MTN MoMo", changes: null };
    expect(last(voice)).toEqual({ kind: "rule_control", control });
    expect(voice.getState()).toMatchObject({ phase: "ready", ruleControl: control, ruleHandoff: null, transaction: null });
    expect(assistantText({ kind: "rule_control", control } as never, "en")).toContain("Nothing changes until you tap “Pause”");

    const stop = session({ ok: true, draft: draft({ intent: "pause_automation", amount_minor: null, recipient: null, source_account_id: "mtn-momo-main", rule_action: "stop_all" }) });
    await stop.voice.ask("Stop all automatic transfers");
    expect(stop.voice.getState().ruleControl).toEqual({ action: "stop_all", accountId: null, accountName: null, changes: null });

    const rule = { kind: "balance_cap", source_account_id: "mtn-momo-main", keep_minor: 50_000 };
    const change = session({ ok: true, draft: draft({ intent: "modify_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    await change.voice.ask("Change my MTN rule to keep 500");
    expect(change.voice.getState().ruleControl).toEqual({
      action: "change",
      accountId: "mtn-momo-main",
      accountName: "MTN MoMo",
      changes: { sourceAccountId: "mtn-momo-main", sourceName: "MTN MoMo", destinationAccountId: null, destinationName: null, keep: pesewas(50_000), dailyLimit: null },
    });
  });

  it("a drafted rule can leave parts out; the editor asks for them", async () => {
    const rule = { kind: "balance_cap", source_account_id: "mtn-momo-main" };
    const { voice } = session({ ok: true, draft: draft({ intent: "create_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    await voice.ask("Set up a rule for my MTN");
    expect(voice.getState().ruleHandoff).toEqual({ sourceAccountId: "mtn-momo-main", sourceName: "MTN MoMo", destinationAccountId: null, destinationName: null, keep: null, dailyLimit: null });
  });

  it("refuses a rule on an account that isn't the user's", async () => {
    const rule = { kind: "balance_cap", source_account_id: "someone-elses", destination_account_id: "gcb-savings", keep_minor: 100 };
    const { voice } = session({ ok: true, draft: draft({ intent: "create_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    await voice.ask("Keep 1 cedi in their account");
    expect(last(voice)).toEqual({ kind: "assistant_error", error: "assistant_unclear" });
    expect(voice.getState().ruleHandoff).toBeNull();
  });

  it("hands airtime over to the Bills screen, filled in (own number, amount)", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ intent: "airtime_purchase", amount_minor: 500, recipient: { type: "self" } }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, ownPhone: "0244123456" });
    await voice.ask("Buy 5 cedis airtime for me");
    expect(last(voice)).toEqual({ kind: "bill_handoff", item: { kind: "airtime", amount: 500, who: null, biller: null } });
    expect(voice.getState()).toMatchObject({ phase: "ready", handoff: { category: "airtime", reference: "0244123456", amount: 500, billerWords: null } });
    expect(assistantText(last(voice)!, "en")).toMatch(/GH₵5\.00 airtime for you/);
  });

  it("says plainly when airtime and cash aren't available yet (real mode), and hands nothing over", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ intent: "airtime_purchase", amount_minor: 500, recipient: { type: "self" } }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, ownPhone: "0244123456", unavailable: ["bills", "cash"] });
    await voice.ask("Buy 5 cedis airtime for me");
    expect(last(voice)).toEqual({ kind: "not_available_yet", feature: "bills" });
    expect(voice.getState().handoff).toBeNull();
    expect(assistantText(last(voice)!, "en")).not.toMatch(/demo|simulat/i);
  });

  it("says plainly when smart rules aren't available yet (real mode), and hands no rule over", async () => {
    const rule = { kind: "balance_cap", source_account_id: "mtn-momo-main", destination_account_id: "gcb-savings", keep_minor: 10000 };
    const assistant = new Fake({ ok: true, draft: draft({ intent: "create_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, unavailable: ["bills", "cash", "rules"] });
    await voice.ask("Keep 100 cedis in MoMo and move the rest to savings");
    expect(last(voice)).toEqual({ kind: "not_available_yet", feature: "rules" });
    expect(voice.getState().ruleHandoff).toBeNull();
    expect(assistantText(last(voice)!, "en")).toMatch(/Automatic rules that move money by themselves need a payment partner.*What works now: reminders/);
    expect(assistantText(last(voice)!, "en")).toMatch(/send money to a person's mobile money number/);
  });

  it("says rules aren't available yet even when the rule itself is incomplete (real mode)", async () => {
    const rule = { kind: "balance_cap", source_account_id: "not-an-account", destination_account_id: null, keep_minor: 10000 };
    const assistant = new Fake({ ok: true, draft: draft({ intent: "create_automation", amount_minor: null, recipient: null, source_account_id: null, rule }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, unavailable: ["rules"] });
    await voice.ask("Keep 100 cedis in MoMo and move the rest to savings");
    expect(last(voice)).toEqual({ kind: "not_available_yet", feature: "rules" });
  });

  it("says bank transfers aren't available yet (real mode) before asking for any bank details", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ recipient: { type: "bank_account", bank_code: null, account_number: null } }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, unavailable: ["bank"] });
    await voice.ask("Send 20 cedis to my bank account");
    expect(last(voice)).toEqual({ kind: "not_available_yet", feature: "bank" });
    expect(voice.getState().phase).toBe("ready");
    expect(assistantText(last(voice)!, "en")).toMatch(/Sending to bank accounts isn't available yet/);
  });

  it("asks which account when none was named, then carries on", async () => {
    const { voice } = session({ ok: true, draft: draft({ source_account_id: null }) });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState().phase).toBe("clarification");
    expect(last(voice)).toEqual({ kind: "choose_account", amount: 2000, cheapest: { name: "MTN MoMo", fee: 50 }, defaultCannot: null });
    expect(voice.getState().accounts.find((a) => a.accountId === "gcb-savings")).toEqual({
      accountId: "gcb-savings", name: "GCB Savings", available: 300_000, fee: 100, arrival: "within_minutes", status: "ok", recommended: false,
    });
    await voice.chooseAccount("someone-elses"); // not offered: ignored
    expect(voice.getState().phase).toBe("clarification");
    await voice.chooseAccount("mtn-momo-main");
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared?.sourceName).toBe("MTN MoMo");
    expect(voice.getState().messages.filter((m) => m.from === "user").at(-1)).toEqual({ from: "user", text: "MTN MoMo" });
  });

  it("uses the default account the user chose instead of asking (ACC-04)", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, defaultAccountId: "gcb-savings" });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared?.sourceName).toBe("GCB Savings"); // shown on the card, so it can be changed
    // ROUTE-001: a cheaper account is offered, never switched to without the user.
    expect(voice.getState().prepared).toMatchObject({
      fee: 100,
      route: { how: "default", cheapest: false, usable: 3, arrival: "within_minutes" },
      cheaper: { accountId: "mtn-momo-main", name: "MTN MoMo", fee: 50, saving: 50, arrival: "instant" },
    });
    const first = voice.getState().transaction!;
    await voice.useCheaperRoute();
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared).toMatchObject({ sourceName: "MTN MoMo", fee: 50, route: { how: "chosen", cheapest: true }, cheaper: null });
    expect(voice.getState().transaction!.id).not.toBe(first.id);
  });

  it("offers the other accounts when the default one can't pay", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, defaultAccountId: "at-money-main" });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState().phase).toBe("clarification");
    expect(last(voice)).toEqual({ kind: "choose_account", amount: 2000, cheapest: { name: "MTN MoMo", fee: 50 }, defaultCannot: "AT Money" });
  });

  it("'whichever account charges the lowest fee': picks the cheapest, even over the default, and says so before confirming", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null, source_preference: "cheapest", amount_minor: 30000 }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, defaultAccountId: "mtn-momo-main" });
    await voice.ask("Send 300 cedis to 055 880 0487 from the cheapest account");
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().prepared).toMatchObject({ sourceName: "GCB Savings", fee: 150, route: { how: "cheapest", cheapest: true, usable: 3, arrival: "within_minutes" }, cheaper: null });
    expect(last(voice)).toMatchObject({ kind: "confirm_summary", fee: 150, cheapestFrom: "GCB Savings" });
  });

  it("asked for the cheapest but none can pay: shows them all, with why", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null, source_preference: "cheapest", amount_minor: 900_000 }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("Send 9000 cedis to 055 880 0487 from the cheapest account");
    expect(voice.getState().phase).toBe("clarification");
    expect(voice.getState().accounts.map((a) => [a.accountId, a.status])).toEqual([
      ["gcb-savings", "insufficient"],
      ["mtn-momo-main", "over_limit"],
      ["telecel-cash-main", "over_limit"],
      ["at-money-main", "over_limit"],
    ]);
    expect(last(voice)).toMatchObject({ kind: "choose_account", cheapest: null });
  });

  it("a named account is used as said, with no comparison", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: "gcb-savings" }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant });
    await voice.ask("Send 20 cedis to 055 880 0487 from my GCB");
    expect(voice.getState().prepared).toMatchObject({ sourceName: "GCB Savings", route: { how: "named", cheapest: false, usable: 0 }, cheaper: null });
  });

  it("asks anyway when the default account can't be used", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, defaultAccountId: "disconnected-account" });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState().phase).toBe("clarification");
  });

  it("checks the draft again: anything but a draft is refused", async () => {
    const { voice } = session({ ok: true, draft: draft({ status: "confirmed" }) });
    await voice.ask("x");
    expect(last(voice)).toEqual({ kind: "assistant_error", error: "assistant_unclear" });
    expect(voice.getState().transaction).toBeNull();
  });

  it("rejects an account that is not the user's", async () => {
    const { voice } = session({ ok: true, draft: draft({ source_account_id: "someone-else" }) });
    await voice.ask("x");
    expect(last(voice)).toEqual({ kind: "assistant_error", error: "assistant_unclear" });
  });

  it("explains assistant errors and goes back to ready", async () => {
    const { voice } = session({ ok: false, error: "assistant_busy" });
    await voice.ask("Send Ama 20");
    expect(last(voice)).toEqual({ kind: "assistant_error", error: "assistant_busy" });
    expect(voice.getState().phase).toBe("ready");
  });

  it("is ignored without an assistant, for blank text, and mid-payment", async () => {
    const plain = new VoiceSession({ delay: async () => {} });
    await plain.ask("Send Ama 20");
    expect(plain.getState().messages).toEqual([]);

    const { assistant, voice } = session({ ok: true, draft: draft() });
    await voice.ask("   ");
    expect(assistant.asked).toEqual([]);
    await voice.ask("Send 20 cedis to 055 880 0487");
    await voice.ask("Send 99 cedis to someone else");
    expect(assistant.asked).toHaveLength(1);
    expect(voice.getState().phase).toBe("prepared");
  });
});

describe("balance questions by typing (read-only)", () => {
  const balanceDraft = (account: string | null) => draft({ intent: "balance_enquiry", amount_minor: null, recipient: null, source_account_id: account });

  it("lists every account with a total, and creates no payment", async () => {
    const { voice } = session({ ok: true, draft: balanceDraft(null) });
    await voice.ask("What's my balance?");
    expect(voice.getState().phase).toBe("ready");
    expect(voice.getState().transaction).toBeNull();
    const message = last(voice)!;
    expect(message).toMatchObject({ kind: "balances", total: 485_000 });
    expect(assistantText(message, "en")).toBe(
      "Your balances: MTN MoMo: GH₵1,250.00 · Telecel Cash: GH₵600.00 · AT Money: GH₵0.00 · GCB Savings: GH₵3,000.00. Total: GH₵4,850.00.",
    );
  });

  it("answers for one account when the user names it", async () => {
    const { voice } = session({ ok: true, draft: balanceDraft("gcb-savings") });
    await voice.ask("How much is in my GCB?");
    expect(assistantText(last(voice)!, "en")).toBe("GCB Savings: GH₵3,000.00.");
  });

  it("says plainly when a provider could not be reached, and leaves it out of the total", () => {
    const text = assistantText({ kind: "balances", lines: [{ name: "MTN MoMo", available: 100 as never }, { name: "AT Money", available: null }], total: 100 as never }, "en");
    expect(text).toBe("Your balances: MTN MoMo: GH₵1.00 · AT Money: balance not available. Total: GH₵1.00 (not counting accounts whose balance isn't available).");
  });
});

describe("ApiTextAssistant", () => {
  const client = (status: number, body: unknown) =>
    new ApiClient("http://x", {}, async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("returns the draft, and maps error codes", async () => {
    expect(await new ApiTextAssistant(client(200, { draft: draft() })).interpret("hi")).toEqual({ ok: true, draft: draft() });
    expect(await new ApiTextAssistant(client(422, { error: "assistant_declined", message: "" })).interpret("hi")).toEqual({ ok: false, error: "assistant_declined" });
    expect(await new ApiTextAssistant(client(500, { error: "weird" })).interpret("hi")).toEqual({ ok: false, error: "assistant_unavailable" });
    expect(await new ApiTextAssistant(client(200, { available: true, kind: "demo_rules" })).kind()).toBe("demo_rules");
    expect(await new ApiTextAssistant(client(200, { available: false, kind: null })).kind()).toBeNull();
    const offline = new ApiTextAssistant(new ApiClient("http://x", {}, () => Promise.reject(new Error("offline"))));
    expect(await offline.interpret("hi")).toEqual({ ok: false, error: "assistant_unavailable" });
    expect(await offline.kind()).toBeNull();
  });
});

describe("draftToRaw", () => {
  it("turns the server's phone recipient back into the raw shape, dropping extra fields", () => {
    expect(draftToRaw(draft())).toEqual({
      intent: "money_transfer",
      language: "en",
      currency: "GHS",
      amount_minor: 2000,
      source_account_id: "telecel-cash-main",
      recipient: { type: "phone_number", phone_number: "+233558800487" },
      reference: null,
      status: "draft",
    });
  });
});

describe("several requests in one message (PRD §10.4)", () => {
  const three: TextAnswer = {
    ok: true,
    draft: draft(),
    drafts: [
      draft({ recipient: { type: "phone_number", e164: "+233558800487", national: "0558800487" }, amount_minor: 10000 }),
      draft({ intent: "airtime_purchase", amount_minor: 2000, recipient: { type: "self" } }),
      draft({ intent: "bill_payment", amount_minor: null, recipient: { type: "biller", biller_name: "internet" } }),
    ],
  };

  it("says the plan, then does one at a time; the rest wait for Next", async () => {
    const { voice } = session(three);
    await voice.ask("Send 100 to 055 880 0487, buy me 20 cedis airtime and pay my internet bill");
    const plan = voice.getState().messages.find((m) => m.from === "assistant" && m.message.kind === "plan");
    expect(plan && plan.from === "assistant" && assistantText(plan.message, "en")).toBe(
      "I'll do these one at a time, and you'll approve each one on its own: 1. Send GH₵100.00 to 055 ••• 0487 2. GH₵20.00 airtime for you 3. Pay your internet bill",
    );
    // The first is a normal transfer with its own card; the others wait.
    expect(voice.getState().phase).toBe("prepared");
    expect(voice.getState().queue.map((q) => q.kind)).toEqual(["airtime", "bill"]);
    await voice.next(); // not while a payment is in progress
    expect(voice.getState().phase).toBe("prepared");

    voice.cancel();
    await voice.next();
    expect(voice.getState()).toMatchObject({ phase: "ready", handoff: { category: "airtime", amount: 2000 }, queue: [{ kind: "bill" }] });
    await voice.next();
    expect(voice.getState()).toMatchObject({ handoff: { category: null, billerWords: "internet", reference: null, amount: null }, queue: [] });
  });

  it("can skip the next one, and a new request drops the rest", async () => {
    const { voice } = session(three);
    await voice.ask("three things");
    voice.cancel();
    voice.skipNext();
    expect(voice.getState().queue.map((q) => q.kind)).toEqual(["bill"]);
    voice.reset();
    expect(voice.getState().queue).toEqual([]);
    await voice.next();
    expect(voice.getState().handoff).toBeNull();
  });

  it("refuses all of them if any one fails our checks", async () => {
    const { voice } = session({ ok: true, draft: draft(), drafts: [draft(), draft({ amount_minor: -5 })] });
    await voice.ask("x and y");
    expect(last(voice)).toEqual({ kind: "assistant_error", error: "assistant_unclear" });
    expect(voice.getState().queue).toEqual([]);
  });
});

describe("scam warnings in the browser demo (FRAUD-001)", () => {
  const words = "Send back the 200 cedis Kofi sent to me by mistake to 055 880 0487";
  const scam = () => session({ ok: true, draft: draft({ amount_minor: 20000, source_account_id: "mtn-momo-main", missing_fields: [] }) });

  it("a 'sent by mistake' request pauses with a warning, and Confirm needs the tick", async () => {
    const { voice } = scam();
    await voice.ask(words);
    const state = voice.getState();
    expect(state.phase).toBe("prepared");
    expect(state.prepared?.risk).toEqual({
      level: "high",
      signals: [{ code: "scam_words", pattern: "refund_mistake" }, { code: "new_recipient" }],
      acknowledged: false,
    });
    expect(last(voice)).toEqual({ kind: "risk_warning", signals: ["scam_words", "new_recipient"] });
    expect(assistantText(last(voice)!, "en")).toMatch(/could be a scam.*not proof/);

    await voice.confirm();
    expect(voice.getState().phase).toBe("prepared"); // not acknowledged: nothing happens
    await voice.confirm(true);
    expect(voice.getState().phase).toBe("authentication");
  });

  it("the gateway itself refuses an unacknowledged high-risk payment", async () => {
    const { voice } = scam();
    await voice.ask(words);
    const gateway = voice["gateway"];
    const result = await gateway.confirmAndAuthorise(voice.getState().transaction!);
    expect(result).toMatchObject({ ok: false, reason: "risk_acknowledgement_required" });
  });

  it("'Report a scam' stops the payment; nothing is sent", async () => {
    const { voice } = scam();
    await voice.ask(words);
    await voice.reportScam();
    expect(voice.getState().phase).toBe("ready");
    expect(voice.getState().transaction?.status).toBe("cancelled");
    expect(last(voice)).toEqual({ kind: "scam_reported", stopped: true });
  });

  it("an ordinary first payment is only a caution: no tick needed", async () => {
    const { voice } = session({ ok: true, draft: draft({ source_account_id: "mtn-momo-main", missing_fields: [] }) });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState().prepared?.risk).toMatchObject({ level: "caution" });
    expect(last(voice)?.kind).toBe("confirm_summary");
    await voice.confirm();
    expect(voice.getState().phase).toBe("authentication");
  });
});

describe("safety (FRAUD-001 part 2)", () => {
  const send = (gateway?: LocalGateway) => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: "mtn-momo-main", missing_fields: [] }) });
    return new VoiceSession({ delay: async () => {}, assistant, ...(gateway ? { gateway } : {}) });
  };

  it("'I've been scammed' opens the Safety screen at the report form", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "fraud_report", amount_minor: null, source_account_id: null, recipient: null, missing_fields: [] }) });
    await voice.ask("I've been scammed");
    expect(voice.getState()).toMatchObject({ phase: "ready", safetyHandoff: { report: true }, transaction: null });
    expect(last(voice)).toEqual({ kind: "safety_handoff" });
    expect(assistantText(last(voice)!, "en")).toMatch(/report it and pause sending/);
  });

  it("'I sent money to the wrong number' explains who can recover it and opens Safety (decision 5)", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "transaction_dispute", amount_minor: null, source_account_id: null, recipient: null, missing_fields: [] }) });
    await voice.ask("I sent money to the wrong number");
    expect(voice.getState()).toMatchObject({ phase: "ready", safetyHandoff: { report: true }, transaction: null });
    expect(last(voice)).toEqual({ kind: "dispute_handoff" });
    expect(assistantText(last(voice)!, "en")).toMatch(/only your network or bank can try to recover it/);
  });

  it("'Cancel that' stops, and nothing is sent", async () => {
    const { voice } = session({ ok: true, draft: draft({ intent: "cancel_action", amount_minor: null, source_account_id: null, recipient: null, missing_fields: [] }) });
    await voice.ask("Cancel that");
    expect(voice.getState().transaction).toBeNull();
    expect(last(voice)).toEqual({ kind: "cancelled" });
  });

  it("while sending is paused, nothing is prepared; the assistant points to Safety and offers no retry", async () => {
    const safety = new LocalSafety();
    await safety.pause("1h");
    const voice = send(new LocalGateway(safety));
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(voice.getState()).toMatchObject({ phase: "failure", result: { reason: "sending_paused", retryAllowed: false }, safetyHandoff: { report: false } });
    expect(assistantText(last(voice)!, "en")).toMatch(/paused.*Open Safety/);
    await safety.resume();
    const again = send(new LocalGateway(safety));
    await again.ask("Send 20 cedis to 055 880 0487");
    expect(again.getState().phase).toBe("prepared");
  });

  it("two declined approvals add a warning; a third pauses sending for 30 minutes, which the user can't lift", async () => {
    const safety = new LocalSafety();
    const gateway = new LocalGateway(safety);
    const decline = async () => {
      const voice = send(gateway);
      await voice.ask("Send 20 cedis to 055 880 0487");
      await voice.confirm(true);
      await voice.decline();
      expect(voice.getState().result).toMatchObject({ reason: "declined" });
    };
    await decline();
    await decline();
    const third = send(gateway);
    await third.ask("Send 20 cedis to 055 880 0487");
    expect(third.getState().prepared?.risk?.signals).toContainEqual({ code: "recent_declines", count: 2, minutes: 30 });
    await third.confirm(true);
    await third.decline();
    expect(safety.activePause()).toMatchObject({ kind: "automatic", reason: "repeated_declines" });
    expect(await safety.resume()).toEqual({ ok: false, error: "automatic_pause" });
    const fourth = send(gateway);
    await fourth.ask("Send 20 cedis to 055 880 0487");
    expect(fourth.getState().result).toMatchObject({ reason: "sending_paused" });
  });

  it("a scam reported from a payment card shows on the Safety screen", async () => {
    const safety = new LocalSafety();
    const voice = send(new LocalGateway(safety));
    await voice.ask("Send 20 cedis to 055 880 0487");
    await voice.reportScam();
    expect(safety.getState().reports.map((r) => r.reason)).toEqual(["scam_warning"]);
  });

  it("a timed pause ends on its own", async () => {
    let now = new Date("2026-12-16T10:00:00Z");
    const safety = new LocalSafety(() => now);
    await safety.pause("1h");
    expect(safety.activePause()).not.toBeNull();
    now = new Date("2026-12-16T11:00:01Z");
    expect(safety.activePause()).toBeNull();
  });
});

describe("the chat home (real mode)", () => {
  const withOptions = (answer: TextAnswer, options: ConstructorParameters<typeof VoiceSession>[0]) => {
    const assistant = new Fake(answer);
    return new VoiceSession({ delay: async () => {}, assistant, ...options });
  };
  const noAccounts = Object.assign(new LocalGateway(), { balances: async () => [] });

  it("answers a spending question in the chat, from the records it was given", async () => {
    const asked: string[] = [];
    const voice = withOptions({ ok: true, draft: draft({ intent: "financial_summary", amount_minor: null, recipient: null }) }, {
      insights: async (q) => (asked.push(q), "This week you spent GH₵12.00, in 2 payments."),
    });
    await voice.ask("How much did I spend this week?");
    expect(asked).toEqual(["How much did I spend this week?"]);
    expect(last(voice)).toEqual({ kind: "insight_answer", text: "This week you spent GH₵12.00, in 2 payments." });
  });

  it("hands off to Insights when there's no answer from the records", async () => {
    const voice = withOptions({ ok: true, draft: draft({ intent: "financial_summary", amount_minor: null, recipient: null }) }, { insights: async () => null });
    await voice.ask("How much did I spend this week?");
    expect(last(voice)).toEqual({ kind: "insights_handoff" });
  });

  it("says to add an account, never 'provider unavailable', when there is none", async () => {
    const send = withOptions({ ok: true, draft: draft({ source_account_id: null }) }, { gateway: noAccounts });
    await send.ask("Send 20 cedis to 055 880 0487");
    expect(last(send)).toEqual({ kind: "no_accounts" });
    const balance = withOptions({ ok: true, draft: draft({ intent: "balance_enquiry", amount_minor: null, recipient: null }) }, { gateway: noAccounts });
    await balance.ask("What is my balance?");
    expect(last(balance)).toEqual({ kind: "no_accounts" });
  });

  it("only promises what works when partners aren't connected", async () => {
    const voice = withOptions({ ok: true, draft: draft({ intent: "help_request", amount_minor: null, recipient: null }) }, { unavailable: ["bills", "cash", "rules", "bank"] });
    await voice.ask("What can you do?");
    const message = last(voice)!;
    expect(message).toEqual({ kind: "only_transfers", limited: true });
    const text = assistantText(message, "en");
    expect(text).toMatch(/open your MTN MoMo menu \(\*170#\)/);
    expect(text).not.toMatch(/send money to any mobile money number|pay bills|withdraw/);
  });
});

describe("no payment partner: the person's own MTN menu (USSD)", () => {
  const noAccounts = Object.assign(new LocalGateway(), { balances: async () => [] });
  const make = (answer: TextAnswer, extra: ConstructorParameters<typeof VoiceSession>[0] = {}) => {
    const assistant = new Fake(answer);
    return { assistant, voice: new VoiceSession({ delay: async () => {}, assistant, gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"], ...extra }) };
  };

  it("sends to a number by opening *170# with the number, amount and reference to type", async () => {
    const { voice } = make({ ok: true, draft: draft({ source_account_id: null, reference: "Food" }) });
    await voice.ask("Send 20 cedis to 055 880 0487 for food");
    const handoff = { code: "*170#", purpose: "send", send: { amount: pesewas(2000), national: "0558800487", reference: "Food" } };
    // First the person confirms: nothing is dialled before a yes.
    expect(last(voice)).toEqual({ kind: "ussd_confirm", handoff });
    expect(voice.getState().ussdConfirm).toEqual(handoff);
    expect(voice.getState().ussd).toBeNull();
    expect(assistantText(last(voice)!, "en")).toMatch(/Please confirm: send GH₵20\.00 to 055 880 0487, reference “Food”.*Say yes or no/);
    await voice.ask("yes");
    expect(last(voice)).toEqual({ kind: "ussd", handoff });
    expect(voice.getState().ussdConfirm).toBeNull();
    expect(voice.getState().ussd).toEqual(handoff);
    expect(voice.getState().prepared).toBeNull();
    const text = assistantText(last(voice)!, "en");
    expect(text).toMatch(/send GH₵20\.00 to 055 880 0487, reference “Food”/);
    expect(text).toMatch(/PIN on MTN's screen; I never see it/);
  });

  it("never puts a number-like or secret reference into the steps", async () => {
    const { voice } = make({ ok: true, draft: draft({ source_account_id: null, reference: "123456" }) });
    await voice.ask("Send 20 cedis to 055 880 0487 ref 123456");
    expect(voice.getState().ussdConfirm?.send?.reference).toBeNull();
  });

  it("sends nothing when the person says no at the confirm, and asks again on an unclear answer", async () => {
    const { voice } = make({ ok: true, draft: draft({ source_account_id: null, reference: "Food" }) });
    await voice.ask("Send 20 cedis to 055 880 0487 for food");
    await voice.ask("hmm");
    expect(last(voice)).toEqual({ kind: "ussd_confirm_again" });
    expect(voice.getState().ussdConfirm).not.toBeNull();
    await voice.ask("no");
    expect(last(voice)).toEqual({ kind: "ussd_cancelled" });
    expect(voice.getState().ussd).toBeNull();
    expect(voice.getState().ussdConfirm).toBeNull();
    expect(assistantText(last(voice)!, "en")).toMatch(/Nothing was sent/);
  });

  describe("the phone's contacts (Android app)", () => {
    const ama = { ok: true as const, draft: draft({ source_account_id: null, recipient: { type: "contact_name", name: "Ama" } }) };
    const lookup = (result: Awaited<ReturnType<PhoneContactLookup>>) => {
      const asked: string[] = [];
      const fn: PhoneContactLookup = async (name) => (asked.push(name), result);
      return { asked, fn };
    };

    it("one match: straight to the confirmation, with only the name sent to the phone's search", async () => {
      const { asked, fn } = lookup({ status: "ok", matches: [{ name: "Ama Mensah", national: "+233558800487" }] });
      const { voice } = make(ama, { phoneContacts: fn });
      await voice.ask("Send Ama 20 cedis");
      expect(asked).toEqual(["Ama"]);
      expect(last(voice)).toEqual({ kind: "ussd_confirm", handoff: { code: "*170#", purpose: "send", send: { amount: pesewas(2000), national: "0558800487", reference: null } } });
    });

    it("several matches: asks which one (no network guessed), then confirms the chosen number", async () => {
      const { fn } = lookup({ status: "ok", matches: [{ name: "Ama Mensah", national: "0558800487" }, { name: "Auntie Ama", national: "0201234567" }, { name: "Ama Mensah", national: "0558800487" }] });
      const { voice } = make(ama, { phoneContacts: fn });
      await voice.ask("Send Ama 20 cedis");
      expect(last(voice)).toEqual({ kind: "clarify_recipient", name: "Ama", count: 2 });
      const options = voice.getState().options;
      expect(options.map((o) => [o.name, o.masked, o.network])).toEqual([
        ["Ama Mensah", "055 ••• 0487", null],
        ["Auntie Ama", "020 ••• 4567", null],
      ]);
      await voice.chooseRecipient(options[1]!.contactId);
      expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { send: { national: "0201234567", amount: 2000 } } });
      // Nothing is dialled before the person says yes.
      expect(voice.getState().ussd).toBeNull();
    });

    it("no match, or access refused on the phone: says so plainly", async () => {
      const none = make(ama, { phoneContacts: lookup({ status: "ok", matches: [{ name: "Ama", national: "12345" }] }).fn });
      await none.voice.ask("Send Ama 20 cedis");
      expect(last(none.voice)).toEqual({ kind: "contact_not_found", name: "Ama" });
      expect(assistantText(last(none.voice)!, "en")).toMatch(/couldn't find Ama in your phone's contacts/);
      const denied = make(ama, { phoneContacts: lookup({ status: "no_permission", matches: [] }).fn });
      await denied.voice.ask("Send Ama 20 cedis");
      expect(last(denied.voice)).toEqual({ kind: "contacts_denied", name: "Ama" });
    });

    it("'send to Mum': the phone book is searched the way people save family (Mummy, Mother…) before asking who", async () => {
      const asked: string[] = [];
      const fn: PhoneContactLookup = async (name) => (asked.push(name), name === "mummy" ? { status: "ok", matches: [{ name: "Mummy ❤", national: "0244111222" }] } : { status: "ok", matches: [] });
      const { voice } = make({ ok: true, draft: draft({ source_account_id: null, recipient: { type: "contact_name", name: "my mum" } }) }, { phoneContacts: fn });
      await voice.ask("Send 20 cedis to my mum");
      expect(asked).toContain("mum");
      expect(asked).toContain("mummy");
      expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { send: { national: "0244111222", amount: 2000 } } });
    });

    it("'buy airtime for Ama': her number comes from the phone's contacts, then the usual confirm", async () => {
      const { fn } = lookup({ status: "ok", matches: [{ name: "Ama Mensah", national: "0558800487" }] });
      const { voice } = make({ ok: true, draft: draft({ intent: "airtime_purchase", amount_minor: 500, source_account_id: null, recipient: { type: "contact_name", name: "Ama" } }) }, { phoneContacts: fn });
      await voice.ask("Buy 5 cedis airtime for Ama");
      expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { purpose: "airtime", airtime: { national: "0558800487", amount: 500 } } });
    });

    it("an app without contact search falls back to asking for the number", async () => {
      const { voice } = make(ama, { phoneContacts: lookup({ status: "unavailable", matches: [] }).fn });
      await voice.ask("Send Ama 20 cedis");
      expect(last(voice)).toEqual({ kind: "ussd_need_number" });
    });
  });

  it("asks for a number when the name isn't a saved recipient (no contacts on the web)", async () => {
    const { voice } = make({ ok: true, draft: draft({ source_account_id: null, recipient: { type: "contact_name", name: "Ama" } }) });
    await voice.ask("Send Ama 20 cedis");
    expect(last(voice)).toEqual({ kind: "ussd_need_number" });
    expect(voice.getState().ussd).toBeNull();
  });

  it("checks the MoMo balance in *170#, bills in *170# Pay Bill, data in *138#", async () => {
    const balance = make({ ok: true, draft: draft({ intent: "balance_enquiry", amount_minor: null, recipient: null }) }).voice;
    await balance.ask("What is my balance?");
    expect(balance.getState().ussd).toMatchObject({ code: "*170#", purpose: "balance" });
    const bill = make({ ok: true, draft: draft({ intent: "bill_payment", recipient: { type: "biller", biller_name: "ECG" } }) }).voice;
    await bill.ask("pay my ECG bill");
    expect(bill.getState().ussdConfirm).toMatchObject({ purpose: "bill" });
    await bill.ask("yes");
    expect(bill.getState().ussd).toMatchObject({ code: "*170#", purpose: "bill" });
    const data = make({ ok: true, draft: draft({ intent: "data_purchase", recipient: { type: "self" } }) }).voice;
    await data.ask("buy data");
    expect(data.getState().ussd).toMatchObject({ code: "*138#", purpose: "data" });
  });

  it("answers airtime balance and Mashup with MTN's codes, without asking the assistant", async () => {
    const { voice, assistant } = make({ ok: true, draft: draft() });
    await voice.ask("Check my airtime");
    expect(voice.getState().ussd).toMatchObject({ code: "*124#", purpose: "airtime_balance" });
    await voice.ask("mashup");
    expect(voice.getState().ussd).toMatchObject({ code: "*567#", purpose: "mashup" });
    expect(assistant.asked).toEqual([]);
  });

  it("is off unless asked for: then 'connect an account' as before", async () => {
    const assistant = new Fake({ ok: true, draft: draft({ source_account_id: null }) });
    const voice = new VoiceSession({ delay: async () => {}, assistant, gateway: noAccounts });
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(last(voice)).toEqual({ kind: "no_accounts" });
    await voice.ask("check my airtime");
    expect(assistant.asked).toHaveLength(2);
  });
});

describe("the reference question (chat home)", () => {
  const ask = (overrides: Record<string, unknown> = {}) => {
    const assistant = new Fake({ ok: true, draft: draft(overrides) });
    const seen: Array<string | undefined> = [];
    const gateway = new LocalGateway();
    const prepare = gateway.prepare.bind(gateway);
    gateway.prepare = (input) => (seen.push(input.note), prepare(input));
    return { voice: new VoiceSession({ delay: async () => {}, assistant, gateway, askReference: true }), seen };
  };

  it("asks once, before anything is asked of the provider; the answer becomes the reference", async () => {
    const { voice, seen } = ask();
    await voice.ask("Send 20 cedis to 055 880 0487");
    expect(last(voice)).toEqual({ kind: "ask_reference" });
    expect(voice.getState().noteQuestion).toBe(true);
    expect(seen).toEqual([]);
    await voice.ask("for school fees");
    expect(seen).toEqual(["school fees"]);
    expect(voice.getState().phase).toBe("prepared");
  });

  it("Skip carries on with no reference", async () => {
    const { voice, seen } = ask();
    await voice.ask("Send 20 cedis to 055 880 0487");
    await voice.skipNote();
    expect(seen).toEqual([undefined]);
    expect(voice.getState().phase).toBe("prepared");
  });

  it("doesn't ask when the request already had one, and refuses a PIN or a number as one", async () => {
    const withRef = ask({ reference: "Buy food" });
    await withRef.voice.ask("Send 20 cedis to 055 880 0487 for Buy food");
    expect(withRef.seen).toEqual(["Buy food"]);
    const { voice, seen } = ask();
    await voice.ask("Send 20 cedis to 055 880 0487");
    await voice.ask("123456");
    expect(last(voice)).toEqual({ kind: "reference_unclear" });
    await voice.ask("my pin is 1234");
    expect(last(voice)).toEqual({ kind: "secret_warning" });
    expect(seen).toEqual([]);
  });

  it("Cancel at the question stops: nothing was asked of the provider", async () => {
    const { voice, seen } = ask();
    await voice.ask("Send 20 cedis to 055 880 0487");
    voice.cancel();
    expect(last(voice)).toEqual({ kind: "cancelled" });
    expect(seen).toEqual([]);
  });
});
