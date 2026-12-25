/**
 * The whole Twi review pack: screen text (from the app's strings) plus worked examples of
 * notifications, the spoken sign-up steps and every assistant reply, which a developer updates by hand.
 */

import { pesewas } from "../../../src/money.js";
import { NOTIFICATION_KINDS, type NotificationData } from "../../../src/notifications.js";
import { assistantText, STRINGS, TWI_DRAFT } from "../i18n";
import type { AssistantMessage } from "../voice/session";
import { noticeText } from "../notifications/text";
import { STEPS } from "../onboarding/flow";
import { stepScript } from "../onboarding/spoken";
import { exampleRow, reviewRows, type ReviewRow } from "./twi";

const p = (cedis: number) => (cedis * 100) as never;
const RULE = { sourceAccountId: "mtn", sourceName: "MTN MoMo", destinationAccountId: "gcb", destinationName: "GCB Savings", keep: p(1000), dailyLimit: p(2000) };
const ITEM = { kind: "transfer" as const, amount: p(100), who: "Ama", biller: null };

/**
 * One or more worked examples of every assistant reply (what the assistant says on screen and
 * aloud). Typed so that a new kind of reply can't be left out of the pack.
 */
export const ASSISTANT_SAMPLES: { [K in AssistantMessage["kind"]]: Array<Extract<AssistantMessage, { kind: K }>> } = {
  clarify_recipient: [{ kind: "clarify_recipient", name: "Ama", count: 2 }],
  choose_account: [
    { kind: "choose_account", amount: p(50), cheapest: null, defaultCannot: null },
    { kind: "choose_account", amount: p(50), cheapest: { name: "Telecel Cash", fee: p(0.5) }, defaultCannot: "GCB Savings" },
  ],
  confirm_summary: [{ kind: "confirm_summary", amount: p(50), fee: p(0.5), recipientName: "Ama Mensah", network: "MTN" }],
  details_changed: [{ kind: "details_changed" }],
  risk_warning: [{ kind: "risk_warning", signals: ["new_recipient", "scam_words"] }],
  scam_reported: [
    { kind: "scam_reported", stopped: true },
    { kind: "scam_reported", stopped: false },
  ],
  auth_started: [{ kind: "auth_started", providerName: "MTN MoMo" }],
  success: [
    { kind: "success", amount: p(50), total: p(50.5), recipientName: "Ama Mensah" },
    { kind: "success", amount: p(50), total: p(50), recipientName: "Ama Mensah" },
  ],
  failed: (["declined", "failed", "refunded", "not_understood", "no_contact", "sending_paused", "offline"] as const).map((reason) => ({ kind: "failed" as const, reason })),
  delayed: [{ kind: "delayed" }],
  still_pending: [{ kind: "still_pending" }],
  dispute_submitted: [{ kind: "dispute_submitted", caseId: "DSP-1042" }],
  cancelled: [{ kind: "cancelled" }],
  need_details: [
    { kind: "need_details", missing: ["amount", "recipient"] },
    { kind: "need_details", missing: ["amount"] },
    { kind: "need_details", missing: ["recipient"] },
    { kind: "need_details", missing: ["bank", "account_number"] },
  ],
  only_transfers: [{ kind: "only_transfers" }, { kind: "only_transfers", limited: true }],
  limit_set: [{ kind: "limit_set", period: "day", max: pesewas(50000) }],
  call: [{ kind: "call", name: "Ama Mensah", national: "0241234567" }, { kind: "call", name: null, national: "0201234567" }],
  wallet_recorded: [
    { kind: "wallet_recorded", network: "mtn", direction: "in", amount: pesewas(5000), counterparty: "AMA MENSAH", balance: pesewas(12050) },
    { kind: "wallet_recorded", network: "telecel", direction: "out", amount: pesewas(2000), counterparty: null, balance: null },
  ],
  wallet_not_read: [{ kind: "wallet_not_read", reason: "duplicate" }, { kind: "wallet_not_read", reason: "unclear" }, { kind: "wallet_not_read", reason: "unreachable" }],
  momo_scam_check: [
    { kind: "momo_scam_check", likely: true, signs: ["asks_send_back", "no_transaction_id", "callback_number"] },
    { kind: "momo_scam_check", likely: false, signs: [] },
  ],
  balance_alert_set: [{ kind: "balance_alert_set", min: pesewas(2000), linked: true }, { kind: "balance_alert_set", min: pesewas(5000), linked: false }],
  balance_alert_removed: [{ kind: "balance_alert_removed", found: true }, { kind: "balance_alert_removed", found: false }],
  balance_alert_show: [{ kind: "balance_alert_show", min: pesewas(2000) }, { kind: "balance_alert_show", min: null }],
  wallet_balance: [{ kind: "wallet_balance", items: [{ network: "mtn", balance: pesewas(10030), asOf: "2026-12-23T10:00:00Z" }] }],
  repeat_none: [{ kind: "repeat_none", who: null }, { kind: "repeat_none", who: "Ama" }],
  call_need_number: [{ kind: "call_need_number", name: "my mum" }],
  call_choose: [{ kind: "call_choose", name: "Ama", people: ["Ama Mensah", "Ama Owusu"] }],
  goal_set: [
    { kind: "goal_set", name: "School fees", target: pesewas(50000), dueOn: "2027-03-31", perWeek: pesewas(4000), updated: false },
    { kind: "goal_set", name: "Christmas", target: pesewas(100000), dueOn: null, perWeek: null, updated: true },
  ],
  goal_progress: [
    { kind: "goal_progress", name: "School fees", change: pesewas(5000), saved: pesewas(15000), target: pesewas(50000), perWeek: pesewas(3000) },
    { kind: "goal_progress", name: "School fees", change: pesewas(-2000), saved: pesewas(13000), target: pesewas(50000), perWeek: null },
    { kind: "goal_progress", name: "Christmas", change: pesewas(5000), saved: pesewas(100000), target: pesewas(100000), perWeek: null },
  ],
  goal_list: [{ kind: "goal_list", items: [{ name: "School fees", saved: pesewas(15000), target: pesewas(50000), dueOn: "2027-03-31" }] }, { kind: "goal_list", items: [] }],
  goal_removed: [{ kind: "goal_removed", name: "Rent" }],
  goal_unknown: [{ kind: "goal_unknown", name: "Car" }],
  goal_error: [{ kind: "goal_error", error: "more_than_saved" }, { kind: "goal_error", error: "unreachable" }],
  debt_set: [{ kind: "debt_set", name: "Ama", owedToMe: true, amount: p(50), total: p(50), added: false }, { kind: "debt_set", name: "Kofi", owedToMe: false, amount: p(20), total: p(30), added: true }],
  debt_paid: [{ kind: "debt_paid", name: "Ama", owedToMe: true, paid: p(20), left: p(30) }, { kind: "debt_paid", name: "Kofi", owedToMe: false, paid: p(30), left: p(0) }],
  debt_list: [{ kind: "debt_list", which: "all", owedToMe: [{ name: "Ama", left: p(30) }], iOwe: [{ name: "Kofi", left: p(20) }] }, { kind: "debt_list", which: "owed_to_me", owedToMe: [], iOwe: [] }],
  debt_removed: [{ kind: "debt_removed", name: "Ama" }],
  debt_unknown: [{ kind: "debt_unknown", name: "Yaw", owedToMe: null }],
  debt_error: [{ kind: "debt_error", error: "unreachable" }],
  budget_set: [{ kind: "budget_set", category: "food", max: p(300), spent: p(120) }, { kind: "budget_set", category: "transport", max: p(100), spent: p(140) }],
  budget_list: [{ kind: "budget_list", items: [{ category: "food", max: p(300), spent: p(250) }, { category: "transport", max: p(100), spent: p(140) }] }, { kind: "budget_list", items: [] }],
  budget_removed: [{ kind: "budget_removed", category: "food", found: true }, { kind: "budget_removed", category: "food", found: false }],
  susu_started: [{ kind: "susu_started", name: "Susu", amount: p(50), frequency: "weekly", collector: null, updated: false }, { kind: "susu_started", name: "Auntie Akos", amount: p(20), frequency: "daily", collector: "Auntie Akos", updated: true }],
  susu_paid: [{ kind: "susu_paid", name: "Office", paid: p(50), total: p(150), count: 3 }],
  susu_payout: [{ kind: "susu_payout", name: "Office", amount: p(1000), paidIn: p(1000) }],
  susu_list: [{ kind: "susu_list", items: [{ name: "Office", amount: p(50), frequency: "weekly", paidIn: p(150), count: 3, paidOut: null }] }, { kind: "susu_list", items: [] }],
  susu_removed: [{ kind: "susu_removed", name: "Office" }],
  susu_which: [{ kind: "susu_which", names: ["Office", "Market"] }, { kind: "susu_which", names: [] }],
  received_yes: [{ kind: "received_yes", mistake: false, items: [{ network: "mtn", amount: p(200), from: "KOFI BOATENG", at: "2026-12-24T10:00:00Z", txnId: "61234567100", pasted: false }] }],
  received_no: [{ kind: "received_no", name: "Kofi", amount: p(200), linked: true, mistake: true }, { kind: "received_no", name: null, amount: p(50), linked: false, mistake: false }],
  limit_removed: [{ kind: "limit_removed", count: 0 }, { kind: "limit_removed", count: 1 }],
  limit_list: [{ kind: "limit_list", items: [] }, { kind: "limit_list", items: [{ period: "week", max: pesewas(100000), spent: pesewas(42000) }] }],
  over_limit: [{ kind: "over_limit", period: "day", max: pesewas(50000), spent: pesewas(42000), amount: pesewas(10000) }],
  reminder_set: [{ kind: "reminder_set", request: "Send 50 cedis to Ama", schedule: { kind: "weekly", day: 5, hour: 18, minute: 0 }, alertsOn: true }, { kind: "reminder_set", request: "Send 500 cedis to my landlord", schedule: { kind: "monthly", day: 1, hour: 9, minute: 0 }, alertsOn: false }],
  reminder_list: [{ kind: "reminder_list", items: [] }, { kind: "reminder_list", items: [{ request: "Send 50 cedis to Ama", schedule: { kind: "daily", day: null, hour: 8, minute: 0 } }] }],
  reminder_stopped: [{ kind: "reminder_stopped", count: 0 }, { kind: "reminder_stopped", count: 1 }, { kind: "reminder_stopped", count: 2 }],
  reminder_failed: [{ kind: "reminder_failed", error: "too_many_reminders" }, { kind: "reminder_failed", error: "unreachable" }],
  which_bank: [{ kind: "which_bank" }],
  which_network: [{ kind: "which_network" }],
  network_set: [{ kind: "network_set", network: "telecel" }],
  ussd_not_on_network: [{ kind: "ussd_not_on_network", purpose: "airtime_balance", network: "telecel" }],
  who_is: [{ kind: "who_is", relation: "sister" }],
  chat: [{ kind: "chat", text: "Accra is the capital of Ghana." }],
  small_talk: (["greeting", "how_are_you", "thanks", "identity", "goodbye", "capabilities", "frustrated", "okay"] as const).map((topic) => ({ kind: "small_talk" as const, topic })),
  insight_answer: [{ kind: "insight_answer", text: "" }],
  no_accounts: [{ kind: "no_accounts" }],
  ussd: (["send", "balance", "momo", "airtime_balance", "data", "mashup"] as const).map((purpose) => ({
    kind: "ussd" as const,
    handoff: { code: purpose === "airtime_balance" ? "*124#" : purpose === "data" ? "*138#" : purpose === "mashup" ? "*567#" : "*170#", purpose, send: purpose === "send" ? { amount: 2000 as never, national: "0241234567", reference: "Food" } : null },
  })),
  ussd_need_number: [{ kind: "ussd_need_number" }],
  contact_not_found: [{ kind: "contact_not_found", name: "Ama" }],
  contacts_denied: [{ kind: "contacts_denied", name: "Ama" }],
  ussd_confirm: [{ kind: "ussd_confirm", handoff: { code: "*170#", purpose: "send", send: { amount: 2000 as never, national: "0241234567", reference: "Food" } } }],
  ussd_confirm_again: [{ kind: "ussd_confirm_again" }],
  ussd_cancelled: [{ kind: "ussd_cancelled" }],
  tick_first: [{ kind: "tick_first" }],
  ask_reference: [{ kind: "ask_reference" }],
  reference_unclear: [{ kind: "reference_unclear" }],
  dispute_handoff: [{ kind: "dispute_handoff" }],
  plan: [{ kind: "plan", items: [ITEM, { kind: "airtime", amount: p(20), who: null, biller: null }] }],
  bill_handoff: [{ kind: "bill_handoff", item: { kind: "bill", amount: p(80), who: null, biller: "ECG" } }],
  cash_handoff: [{ kind: "cash_handoff", item: { kind: "cash_out", amount: p(100), who: null, biller: null } }],
  not_available_yet: [
    { kind: "not_available_yet", feature: "bills" },
    { kind: "not_available_yet", feature: "cash" },
  ],
  insights_handoff: [{ kind: "insights_handoff" }],
  safety_handoff: [{ kind: "safety_handoff" }],
  rule_handoff: [{ kind: "rule_handoff", rule: RULE }],
  rule_control: (["pause", "resume", "stop_all", "change"] as const).map((action) => ({
    kind: "rule_control" as const,
    control: { action, accountId: "mtn", accountName: "MTN MoMo", changes: action === "change" ? { ...RULE, dailyLimit: null } : null },
  })),
  balances: [{ kind: "balances", lines: [{ name: "MTN MoMo", available: p(1250) }, { name: "GCB Savings", available: null }], total: p(1250) }],
  assistant_error: (["assistant_unavailable", "assistant_busy", "assistant_declined", "assistant_unclear", "too_many_requests", "assistant_too_many"] as const).map((error) => ({ kind: "assistant_error" as const, error })),
  secret_warning: [{ kind: "secret_warning" }],
  correction_unclear: [{ kind: "correction_unclear" }],
  same_amount: [{ kind: "same_amount" }],
  contacts_off: [{ kind: "contacts_off", name: "Kofi" }],
  name_mismatch: [{ kind: "name_mismatch", expected: "Yaw Darko", registered: "Kwabena Ofori", amount: p(50), fee: p(0.5) }],
  no_recent: [
    { kind: "no_recent", yesterday: true },
    { kind: "no_recent", yesterday: false },
  ],
  say_again: [{ kind: "say_again" }],
  mic_problem: (["not_allowed", "no_speech", "unsupported", "failed", "busy", "service"] as const).map((problem) => ({ kind: "mic_problem" as const, problem })),
};

const SAMPLE: NotificationData = {
  amount_minor: 5000,
  counterparty: "Ama Mensah",
  account_name: "MTN MoMo",
  rule_name: "Save my extra",
  reason: "daily_limit_reached",
  reference: "TX-1234",
  reference_masked: "••••4521",
  due_date: "2026-12-24",
  device: "a Samsung phone",
  ends_at: "2026-12-18T09:00:00Z",
};

export function packRows(): ReviewRow[] {
  const rows = reviewRows(STRINGS.en, TWI_DRAFT);
  for (const kind of NOTIFICATION_KINDS) {
    const n = { id: "x", kind, data: { ...SAMPLE, ...(kind === "money_received" ? { cash: "cash_in" as const } : {}) }, createdAt: "2026-12-17T10:00:00Z", read: false };
    const en = noticeText(n, true);
    const tw = noticeText(n, false);
    rows.push(exampleRow(`notifications_text.${kind}.title`, en.title, tw.title));
    rows.push(exampleRow(`notifications_text.${kind}.body`, en.body, tw.body));
  }
  for (const step of STEPS) {
    const context = { typedPhone: step === "phone" ? "024 412 3456" : null, sentTo: "024 412 3456" };
    rows.push(exampleRow(`spoken_signup.${step}`, stepScript(step, "en", context), stepScript(step, "tw", context)));
  }
  for (const [kind, samples] of Object.entries(ASSISTANT_SAMPLES) as Array<[string, AssistantMessage[]]>) {
    samples.forEach((message, i) => {
      const en = assistantText(message, "en");
      const tw = assistantText(message, "tw");
      if (en !== "" || tw !== "") rows.push(exampleRow(`assistant_replies.${kind}${samples.length > 1 ? `.${i + 1}` : ""}`, en, tw));
    });
  }
  return rows;
}
