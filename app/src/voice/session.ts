/**
 * The voice assistant's conversation logic, without any UI.
 *
 * Each step goes through the tested core:
 *   validateIntent()  checks what the (scripted) AI proposed
 *   matchContacts()   finds "Ama" on the device
 *   PaymentGateway    verifies the name, quotes the fee, authorises, submits:
 *                     in the browser (LocalGateway) or via the API (ApiGateway)
 *
 * The UI subscribes to state changes and calls the actions (start, choose,
 * confirm, approve...). Actions that are not allowed in the current phase are
 * ignored, e.g. the microphone cannot start during authentication.
 */

import { buildDisputeDossier, type DisputeDossier, type DossierResult, type ProviderCallback } from "../../../src/dispute.js";
import { validateIntent, type ValidatedIntent } from "../../../src/intent.js";
import { isSafeToRetry, transition, type Transaction } from "../../../src/lifecycle.js";
import { add, parseCedis, pesewas, type Pesewas } from "../../../src/money.js";
import { maskPhone, normalizeGhanaPhone, type GhanaPhone } from "../../../src/phone.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import type { MockOutcome } from "../../../src/provider/mock.js";
import type { Arrival, ProviderError } from "../../../src/provider/types.js";
import { cheaperRoute, type Route, type RouteStatus } from "../../../src/routing.js";
import { scamPatternIn, type RiskSignal } from "../../../src/risk.js";
import { matchContacts } from "./contacts";
import { bankById, bankIn, type UssdBank } from "./banks";
import { reminderIn, type ReminderSchedule } from "../../../src/money-reminders.js";
import { asksForReminders, stopsReminder, type RemindersBackend, type SavedReminder } from "./reminders";
import type { MenuActivityBackend, MenuStatus } from "../activity/menu";
import { limitIn, type LimitPeriod, type SpendLimitsBackend } from "./limits";
import { callIn, repeatIn } from "./calls";
import { looksLikeMomoSms } from "../../../src/momo-sms.js";
import { asksIfReal, looksLikeScam, momoScamSigns, type ScamSign } from "../../../src/momo-scam.js";
import { balanceAlertIn, type WalletBackend } from "../wallet/wallet";
import { findGoal, goalIn, perWeek, type GoalError, type SavingsGoalsBackend } from "./savings";
import { debtIn, findDebt, type DebtError, type DebtsBackend } from "./debts";
import { budgetIn, type BudgetsBackend } from "./budgets";
import { findSusu, susuIn, type Susu, type SusuBackend } from "./susu";
import { receivedIn, type MoneyCheckBackend } from "../wallet/check";
import { bundleChoice, networkIn, ussdAvailable, ussdCode, ussdShortcut, type MomoNetwork, type UssdHandoff, type UssdPurpose } from "./ussd";
import { smallTalk, soundsTwi, type SmallTalkTopic } from "./smalltalk";
import { matchSavedByName, namesAgree, RecipientBook, recencyOf, type SaveError } from "../recipients/book";
import { draftToRaw, type AssistantErrorCode, type TextAnswer, type TextAssistant } from "./assistant";
import { MIN_CONFIDENCE, type HeardError, type SpeechInput } from "./speech";
import { LocalGateway, phonePayee, type GatewayResult, type Payee, type PaymentGateway, type PaymentRisk, type Quote, type ScamReportReason } from "./gateway";
import { bankNamed, checkAccountNumber, maskAccount } from "../../../src/banks.js";
import { SAMPLES, type Sample } from "./samples";

export type Phase =
  | "ready"
  | "listening"
  | "processing"
  | "speaking"
  | "clarification"
  | "prepared"
  | "authentication"
  | "success"
  | "failure";

export const PHASES: readonly Phase[] = [
  "ready",
  "listening",
  "processing",
  "speaking",
  "clarification",
  "prepared",
  "authentication",
  "success",
  "failure",
];

export type FailureReason =
  /** The app couldn't reach its own server (e.g. the test site waking up after a quiet spell). */
  | "server_unreachable"
  | "declined"
  | "failed"
  /** Failed after the money had left (pending/unknown): the provider returned it. */
  | "refunded"
  | "not_understood"
  | "no_contact"
  /** A scam warning wasn't acknowledged (the card asks first, so this is a safety net). */
  | "risk_acknowledgement_required"
  /** FRAUD-001: sending money is paused (by the user, or after declined approvals). */
  | "sending_paused"
  /** Phase 5: the device is offline; nothing was sent (payments always need the provider). */
  | "offline"
  | ProviderError;

/** What the assistant says. The UI turns these into English or Twi text. */
export type AssistantMessage =
  | { kind: "clarify_recipient"; name: string; count: number }
  /** cheapest: the suggested account; defaultCannot: the default account's name when it can't pay this. */
  | { kind: "choose_account"; amount: Pesewas; cheapest: { name: string; fee: Pesewas } | null; defaultCannot: string | null }
  /** cheapestFrom: the account picked because the user asked for the lowest fee (ROUTE-001), said aloud. */
  | { kind: "confirm_summary"; amount: Pesewas; fee: Pesewas; recipientName: string; network: string; cheapestFrom?: string }
  | { kind: "details_changed" }
  /** FRAUD-001: said before confirming a payment with a high scam warning. */
  | { kind: "risk_warning"; signals: RiskSignal["code"][] }
  /** After "Report a scam": whether the payment was stopped. */
  | { kind: "scam_reported"; stopped: boolean }
  | { kind: "auth_started"; providerName: string }
  | { kind: "success"; amount: Pesewas; total: Pesewas; recipientName: string }
  | { kind: "failed"; reason: FailureReason }
  | { kind: "delayed" }
  | { kind: "still_pending" }
  | { kind: "dispute_submitted"; caseId: string }
  | { kind: "cancelled" }
  /** Typed request: what is still needed before a payment can be prepared. */
  | { kind: "need_details"; missing: Array<"amount" | "recipient" | "bank" | "account_number"> }
  /** Typed request for something other than sending money (not handled here yet). */
  /** limited: real mode before partners, so only sending, balances and spending questions work. */
  | { kind: "only_transfers"; limited?: boolean; network?: MomoNetwork }
  /** Everyday chat (hello, thanks, who are you), answered on the phone without the assistant service. */
  | { kind: "small_talk"; topic: SmallTalkTopic; name?: string }
  /** The AI's own conversational answer, already in the person's language (English, Twi or both). */
  | { kind: "chat"; text: string }
  /** An answer about the user's own spending, worked out from their records (already in their language). */
  | { kind: "insight_answer"; text: string }
  /** Asked for balances with no account connected. */
  | { kind: "no_accounts" }
  /** No payment partner: do it in the person's own MTN menu (the card opens the dialer). */
  | { kind: "ussd"; handoff: UssdHandoff }
  /** Sending through MTN's menu needs a number (or a saved recipient). */
  | { kind: "ussd_need_number" }
  /** The phone's contacts were searched for a name and nobody matched. */
  | { kind: "contact_not_found"; name: string }
  /** Spending limits (PRD balance protection). */
  | { kind: "limit_set"; period: LimitPeriod; max: Pesewas }
  | { kind: "call"; name: string | null; national: string }
  | { kind: "repeat_none"; who: string | null }
  | { kind: "wallet_recorded"; network: "mtn" | "telecel" | "at" | null; direction: "in" | "out"; amount: Pesewas; counterparty: string | null; balance: Pesewas | null }
  | { kind: "wallet_not_read"; reason: "duplicate" | "unclear" | "unreachable" }
  | { kind: "momo_scam_check"; likely: boolean; signs: ScamSign[] }
  | { kind: "balance_alert_set"; min: Pesewas; linked: boolean }
  | { kind: "balance_alert_removed"; found: boolean }
  | { kind: "balance_alert_show"; min: Pesewas | null }
  | { kind: "wallet_balance"; items: Array<{ network: "mtn" | "telecel" | "at"; balance: Pesewas; asOf: string }> }
  | { kind: "call_need_number"; name: string }
  | { kind: "call_choose"; name: string; people: string[] }
  | { kind: "goal_set"; name: string; target: Pesewas; dueOn: string | null; perWeek: Pesewas | null; updated: boolean }
  | { kind: "goal_progress"; name: string; change: Pesewas; saved: Pesewas; target: Pesewas; perWeek: Pesewas | null }
  | { kind: "goal_list"; items: Array<{ name: string; saved: Pesewas; target: Pesewas; dueOn: string | null }> }
  | { kind: "goal_removed"; name: string }
  | { kind: "goal_unknown"; name: string }
  | { kind: "goal_error"; error: GoalError }
  | { kind: "debt_set"; name: string; owedToMe: boolean; amount: Pesewas; total: Pesewas; added: boolean }
  | { kind: "debt_paid"; name: string; owedToMe: boolean; paid: Pesewas; left: Pesewas }
  | { kind: "debt_list"; which: "owed_to_me" | "i_owe" | "all"; owedToMe: Array<{ name: string; left: Pesewas }>; iOwe: Array<{ name: string; left: Pesewas }> }
  | { kind: "debt_removed"; name: string }
  | { kind: "debt_unknown"; name: string; owedToMe: boolean | null }
  | { kind: "debt_error"; error: DebtError }
  | { kind: "budget_set"; category: string; max: Pesewas; spent: Pesewas }
  | { kind: "budget_list"; items: Array<{ category: string; max: Pesewas; spent: Pesewas }> }
  | { kind: "budget_removed"; category: string; found: boolean }
  | { kind: "susu_started"; name: string; amount: Pesewas; frequency: "daily" | "weekly" | "monthly"; collector: string | null; updated: boolean }
  | { kind: "susu_paid"; name: string; paid: Pesewas; total: Pesewas; count: number }
  | { kind: "susu_payout"; name: string; amount: Pesewas; paidIn: Pesewas }
  | { kind: "susu_list"; items: Array<{ name: string; amount: Pesewas; frequency: "daily" | "weekly" | "monthly"; paidIn: Pesewas; count: number; paidOut: Pesewas | null }> }
  | { kind: "susu_removed"; name: string }
  | { kind: "susu_which"; names: string[] }
  /** "Did Kofi send me 200?": yes, from the network's own MoMo message(s). */
  | { kind: "received_yes"; items: Array<{ network: "mtn" | "telecel" | "at" | null; amount: Pesewas; from: string | null; at: string; txnId: string | null; pasted: boolean }>; mistake: boolean }
  /** No MoMo message shows it (linked false: no wallet linked, so nothing to check against). */
  | { kind: "received_no"; name: string | null; amount: Pesewas | null; linked: boolean; mistake: boolean }
  | { kind: "limit_removed"; count: number }
  | { kind: "limit_list"; items: Array<{ period: LimitPeriod; max: Pesewas; spent: Pesewas }> }
  /** A payment stopped because it would go over a limit the person set. */
  | { kind: "over_limit"; period: LimitPeriod; max: Pesewas; spent: Pesewas; amount: Pesewas }
  /** A money reminder was saved; alertsOn false: this phone isn't set up for alerts yet. */
  | { kind: "reminder_set"; request: string; schedule: ReminderSchedule; alertsOn: boolean }
  | { kind: "reminder_list"; items: Array<{ request: string; schedule: ReminderSchedule }> }
  | { kind: "reminder_stopped"; count: number }
  | { kind: "reminder_failed"; error: string }
  /** Asked once: which bank the person sends from with its USSD menu. */
  | { kind: "which_bank" }
  /** Asked once: which network the person's mobile money is on (MTN, Telecel or AT). */
  | { kind: "which_network" }
  | { kind: "network_set"; network: MomoNetwork }
  /** That menu isn't confirmed on their network (Telecel airtime balance, Mashup off MTN). */
  | { kind: "ussd_not_on_network"; purpose: UssdPurpose; network: MomoNetwork }
  /** "Send my sister 50": a relation, not a name. Asks who they are; the next answer completes the send. */
  | { kind: "who_is"; relation: string }
  /** The person said no to contact access on the phone. */
  | { kind: "contacts_denied"; name: string }
  | { kind: "ussd_confirm"; handoff: UssdHandoff }
  | { kind: "ussd_confirm_again" }
  | { kind: "ussd_cancelled" }
  /** "Yes" with a serious scam warning still unticked: tick it first. */
  | { kind: "tick_first" }
  /** One optional question before the fee is asked for: what the reference should say. */
  | { kind: "ask_reference" }
  | { kind: "reference_unclear" }
  | { kind: "dispute_handoff" }
  /** Several requests in one message (PRD §10.4): done one at a time, each approved on its own. */
  | { kind: "plan"; items: RequestSummary[] }
  /** Bills, airtime and data are finished on the Bills screen, filled in from the request. */
  | { kind: "bill_handoff"; item: RequestSummary }
  /** Cash with an agent is finished on the Cash screen (CASH-001), filled in from the request. */
  | { kind: "cash_handoff"; item: RequestSummary }
  | { kind: "not_available_yet"; feature: "bills" | "cash" | "rules" | "bank" }
  /** A question about past spending is answered on the Insights screen (INS-001). */
  | { kind: "insights_handoff" }
  /** FRAUD-001: "I've been scammed" → the Safety screen, where a report is made and sending can be paused. */
  | { kind: "safety_handoff" }
  /** An automation rule, drafted from the request: the user reviews it and switches it on themselves (PRD §18.3). */
  | { kind: "rule_handoff"; rule: RuleHandoff }
  | { kind: "rule_control"; control: RuleControl }
  /** Read-only answer to "What's my balance?". null amount: that provider could not be reached. */
  | { kind: "balances"; lines: Array<{ name: string; available: Pesewas | null }>; total: Pesewas | null }
  | { kind: "assistant_error"; error: AssistantErrorCode }
  /** The words looked like a PIN, password or code: not sent anywhere. */
  | { kind: "secret_warning" }
  /** A change while the card shows didn't contain a usable amount. */
  | { kind: "correction_unclear" }
  | { kind: "same_amount" }
  /** A name was given but the user didn't allow contact access. */
  | { kind: "contacts_off"; name: string }
  /** REC-08: the provider's registered name isn't the name the user expected. */
  | { kind: "name_mismatch"; expected: string; registered: string; amount: Pesewas; fee: Pesewas }
  /** "The person I paid yesterday", but nobody was paid then (or ever, on this device). */
  | { kind: "no_recent"; yesterday: boolean }
  /** Speech recognition was unsure: please repeat. */
  | { kind: "say_again" }
  | { kind: "mic_problem"; problem: Exclude<HeardError, "aborted"> };

/** One request, in words the UI can show ("Send GH₵100 to Ama", "GH₵20 airtime for you"). */
export type RequestSummary = {
  kind: "transfer" | "airtime" | "data" | "bill" | "balance" | "cash_out" | "cash_in" | "rule" | "other";
  amount: Pesewas | null;
  /** The person (name or masked number); null with kind airtime/data means "you". */
  who: string | null;
  /** What the user called the biller ("internet", "ECG"). */
  biller: string | null;
};

/** What the Bills screen is filled in with. */
export type BillHandoff = {
  category: "airtime" | "data" | null;
  /** What the user called the biller; the Bills screen matches it. */
  billerWords: string | null;
  /** Phone number (airtime/data) or meter/customer number, as known. */
  reference: string | null;
  amount: Pesewas | null;
  /** ROUTE-001: the user asked for the account with the lowest fee. */
  cheapest: boolean;
};

/**
 * What the rule editor is filled in with. Parts the user didn't say stay null:
 * the editor asks for them. Never saved or active until the user does it.
 */
export type RuleHandoff = {
  sourceAccountId: string | null;
  sourceName: string | null;
  destinationAccountId: string | null;
  destinationName: string | null;
  keep: Pesewas | null;
  dailyLimit: Pesewas | null;
};

/**
 * A rule that already exists: pause it, turn it back on, pause every rule, or change it. The
 * Automation screen finds the rule (by the account named) and the user taps to confirm there.
 */
export type RuleControl = {
  action: "pause" | "resume" | "stop_all" | "change";
  accountId: string | null;
  accountName: string | null;
  /** "change" only: what to change (unsaid parts null). */
  changes: RuleHandoff | null;
};

/** n: how many earlier replies of the same kind this conversation has had, so a repeat can be worded differently. */
/** lang: "tw" when the person wrote or spoke Twi, so this reply is shown and said in Twi whatever the app's language. */
export type Message = { from: "user"; text: string } | { from: "assistant"; message: AssistantMessage; n?: number; lang?: "tw" };

/**
 * An account the user can pay from, offered when they didn't name one, with what
 * its provider quoted for this payment (ROUTE-001). null balance: provider unreachable.
 * fee null: no quote. status says why an account can't be used; only "ok" can be picked.
 */
export type AccountOption = {
  accountId: string;
  name: string;
  available: Pesewas | null;
  fee: Pesewas | null;
  arrival: Arrival | null;
  status: RouteStatus;
  recommended: boolean;
};

/** How the account on the card was picked, so the card can say so (ROUTE-001: disclose the route). */
export type RouteChoice = "named" | "default" | "chosen" | "cheapest";

export type PhoneContactMatch = { name: string; national: string };
export type PhoneContactLookup = (name: string) => Promise<{ status: "ok" | "no_permission" | "unavailable"; matches: PhoneContactMatch[] }>;

export type ClarifyOption = { contactId: string; name: string; masked: string; network: string | null };

export type Prepared = {
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  recipientName: string;
  recipientMasked: string;
  network: string;
  sourceName: string;
  /** REC-08: set when the user expected a different name (from contacts or saved recipients). */
  expectedName: string | null;
  /** A bank account (REC-07): recipientMasked is the account's last digits and network the bank. */
  bank?: true;
  /** How the account was picked, whether it is the cheapest, and of how many accounts that could pay. */
  route: { how: RouteChoice; cheapest: boolean; usable: number; arrival: Arrival | null };
  /** FRAUD-001: the scam check on this payment (null if none). */
  risk: PaymentRisk | null;
  /** A cheaper account the user could switch to (never switched for them). */
  cheaper: { accountId: string; name: string; fee: Pesewas; saving: Pesewas; arrival: Arrival | null } | null;
  /** The payment's reference ("Buy food"), sent to the provider as the payment note. */
  note?: string | null;
};

export type Result = {
  status: "successful" | "failed" | "pending" | "unknown";
  providerReference: string | null;
  reason: FailureReason | null;
  /** False while money may still be moving (pending/unknown): never retry blindly. */
  retryAllowed: boolean;
};

export type VoiceState = {
  phase: Phase;
  transcript: string;
  language: Sample["language"] | null;
  messages: Message[];
  options: ClarifyOption[];
  /** Asking which account to pay from (PRD §10.3); empty otherwise. */
  accounts: AccountOption[];
  /** Waiting for the payment's reference (or Skip); the next words answer it. */
  noteQuestion?: boolean;
  prepared: Prepared | null;
  /** True when details changed after preparing, so the user must confirm afresh. */
  changed: boolean;
  /**
   * Waiting for approval on the provider's prompt. `simulated`: the prototype's stand-in buttons
   * answer it. Otherwise it's the provider's real prompt (a sandbox or live provider): the app can
   * only check, and `waiting` says the last check found it not approved yet.
   */
  authorisation: { providerName: string; instructions: string; simulated: boolean; waiting: boolean } | null;
  result: Result | null;
  nextOutcome: MockOutcome;
  transaction: Transaction | null;
  /** Every provider response about the submitted transaction: dispute evidence. */
  callbacks: ProviderCallback[];
  dispute: { caseId: string; dossier: DisputeDossier } | null;
  /** Requests from the same message still to do, in order (PRD §10.4). */
  queue: RequestSummary[];
  /** Set when the current request continues on the Bills screen. */
  handoff: BillHandoff | null;
  /** Set when the current request continues on the Cash screen. */
  cashHandoff: { kind: "cash_out" | "cash_in"; amount: Pesewas | null } | null;
  /** Set when the current request is a rule to review on the Rules screen. */
  ruleHandoff: RuleHandoff | null;
  ruleControl: RuleControl | null;
  /** Set when the current request is a question for Insights: the words, to ask there. */
  insightsHandoff: { question: string } | null;
  /** FRAUD-001: open the Safety screen (report: start on the report form). */
  safetyHandoff: { report: boolean } | null;
  /** After a successful payment to someone not saved yet: offer to save them (REC-09). */
  saveOffer: { name: string; masked: string; saved: boolean } | null;
  /** Open the person's own MTN menu with these details (no payment partner connected). */
  ussd?: UssdHandoff | null;
  /** A send through MTN's menu waiting for the person's yes (nothing is dialled before it). */
  ussdConfirm?: UssdHandoff | null;
  /** A call to make: the dialer opens with this number (the person presses call). */
  call?: { national: string; name: string | null } | null;
  /** Waiting for "which network is your MoMo on?" (the chat shows MTN, Telecel and AT to tap). */
  networkQuestion?: boolean;
  /** Waiting for "which bank do you send from?" (the chat shows common banks to tap). */
  bankQuestion?: boolean;
};

export type SessionOptions = {
  /** Pause between animation steps. Tests pass a no-op. */
  delay?: (ms: number) => Promise<void>;
  /** Stop when this phase is reached (used to jump to a state in the prototype). */
  stopAt?: Phase;
  /** Where payments go. Default: in the browser (LocalGateway). */
  gateway?: PaymentGateway;
  /** Understands typed requests. Absent in the in-browser demo (no AI service there). */
  assistant?: TextAssistant;
  /** Real microphone input. Absent: the orb plays the scripted demo phrases. */
  speech?: SpeechInput;
  /** AUTH-09: false if the user declined contact access; names can't be looked up then. Default true. */
  contactsAllowed?: boolean;
  /**
   * The phone's own contacts (the Android app): searched on the phone for one name; only the
   * matches come back, never the whole list. Absent on the web, which can't read contacts.
   */
  phoneContacts?: PhoneContactLookup;
  /**
   * Which network the person's mobile money is on, remembered on this phone. get() null: ask
   * once, the first time a network's menu is needed. Absent: MTN (as before other networks).
   */
  momoNetwork?: { get(): MomoNetwork | null; set(network: MomoNetwork): void };
  /** The bank the person sends from with its USSD menu, remembered on this phone. Absent: bank transfers aren't offered. */
  myBank?: { get(): string | null; set(id: string): void };
  /** Money reminders (real mode): the server notifies at the time; absent, "remind me…" isn't offered. */
  reminders?: RemindersBackend;
  /** What the person asked to be called (Profile), for greetings. */
  userName?: () => string | null;
  /** Real mode: payments made in a network's or bank's menu are kept in Activity. */
  menuActivity?: MenuActivityBackend;
  /** Spending limits the person set: every payment is checked before it is confirmed. */
  spendLimits?: SpendLimitsBackend;
  /** The MoMo wallet linked from the networks' own messages (pasted or read on the phone). */
  wallet?: WalletBackend;
  /** Savings goals the person keeps (counts only; the money stays where they keep it). */
  savingsGoals?: SavingsGoalsBackend;
  /** Who owes the person money and whom they owe (their own record; no money moves). */
  debts?: DebtsBackend;
  /** Monthly budgets per spending category (LIVE). */
  budgets?: BudgetsBackend;
  /** Susu contributions the person keeps count of (LIVE). */
  susu?: SusuBackend;
  /** "Did Kofi send me 200?", checked against the linked MoMo messages only. */
  moneyCheck?: MoneyCheckBackend;
  /** ACC-04: pay from this account when the user doesn't name one (they chose it in Accounts). Absent: ask each time. */
  defaultAccountId?: string | null;
  /** The user's own number, for "buy me airtime". */
  ownPhone?: string | null;
  /** Saved and recent recipients on this device. Default: this browser's storage. */
  recipients?: RecipientBook;
  /** Features that aren't available here (real mode, until a partner): the assistant says so instead of handing off. */
  unavailable?: ReadonlyArray<"bills" | "cash" | "rules" | "bank">;
  /** Answers spending questions from the user's own records, in the chat. Absent: hand off to the Insights screen. */
  insights?: (question: string) => Promise<string | null>;
  /** Ask once for a reference ("Buy food") when a transfer doesn't have one (the chat home). Skippable. */
  askReference?: boolean;
  /**
   * Real mode with no account to send from: send (and check balances, airtime, data) through the
   * person's own MTN menu. The app opens the dialer; MTN's screens do the rest, PIN included.
   */
  ussd?: boolean;
};

/** The demo's usual source account (Telecel Cash, as in the spec's confirm card); used by "jump to state". */
export const DEFAULT_SOURCE_ACCOUNT = "telecel-cash-main";

const ACCOUNT_IDS = DEMO_PROVIDERS.flatMap((p) => p.accounts.map((a) => a.id));
const accountNameOf = (id: string | null): string | null =>
  id === null ? null : (DEMO_PROVIDERS.flatMap((p) => p.accounts).find((a) => a.id === id)?.displayName ?? null);


/**
 * Words that look like someone sharing a PIN, password or one-time code.
 * The app never needs these (approval happens on the provider's own screen),
 * so such text is not sent to the assistant at all.
 */
export function mentionsSecret(text: string): boolean {
  return /\b(pin|password|passcode|passwd|otp|one[- ]time (?:code|password)|verification code|secret code)\b/i.test(text);
}

/**
 * The amount in a short correction ("make it 150 cedis", "GH₵12.50 instead").
 * Digits only; phone-number-like runs are ignored. null if none, or several.
 */
export function amountIn(text: string): Pesewas | null {
  const found = [...text.matchAll(/(?:gh₵|ghs|₵)?\s*(\d[\d,]*(?:\.\d+)?)/gi)]
    .map((m) => m[1] ?? "")
    .filter((digits) => digits.replace(/[^\d]/g, "").length < 9);
  if (found.length !== 1) return null;
  const parsed = parseCedis(found[0]!);
  return parsed.ok && parsed.pesewas > 0 ? parsed.pesewas : null;
}

/** A request in words (for the plan and the "Next" button). */
export function summarise(intent: ValidatedIntent): RequestSummary {
  const r = intent.recipient;
  const who =
    r?.type === "contact_name"
      ? r.name
      : r?.type === "phone_number"
        ? maskPhone({ e164: r.e164, national: r.national })
        : r?.type === "bank_account"
          ? [r.bank_code ? (bankNamed(r.bank_code)?.name ?? r.bank_code) : "a bank account", r.account_number ? maskAccount(r.account_number) : ""].join(" ").trim()
          : null;
  const kinds: Partial<Record<ValidatedIntent["intent"], RequestSummary["kind"]>> = {
    money_transfer: "transfer",
    airtime_purchase: "airtime",
    data_purchase: "data",
    bill_payment: "bill",
    balance_enquiry: "balance",
    cash_out: "cash_out",
    cash_in: "cash_in",
    create_automation: "rule",
  };
  return { kind: kinds[intent.intent] ?? "other", amount: intent.amountMinor, who, biller: r?.type === "biller" ? r.biller_name : null };
}

/** Someone the user might mean: from saved recipients, recent payees or phone contacts. */
type Person = { id: string; phone: GhanaPhone; name: string; expected: string };

class Halt extends Error {}
class Aborted extends Error {}

const initialState = (nextOutcome: MockOutcome = "successful"): VoiceState => ({
  phase: "ready",
  transcript: "",
  language: null,
  messages: [],
  options: [],
  accounts: [],
  prepared: null,
  changed: false,
  authorisation: null,
  result: null,
  nextOutcome,
  transaction: null,
  callbacks: [],
  dispute: null,
  queue: [],
  handoff: null,
  cashHandoff: null,
  ruleHandoff: null,
  ruleControl: null,
  insightsHandoff: null,
  safetyHandoff: null,
  saveOffer: null,
  ussd: null,
  ussdConfirm: null,
  call: null,
  networkQuestion: false,
  bankQuestion: false,
});

const RULE_INTENTS: ReadonlySet<string> = new Set(["create_automation", "modify_automation", "pause_automation"]);

export class VoiceSession {
  private state: VoiceState = initialState();
  private readonly listeners = new Set<() => void>();
  private readonly delay: (ms: number) => Promise<void>;
  /** Cleared once reached, so later actions run normally. */
  private stopAt: Phase | undefined;
  readonly gateway: PaymentGateway;
  readonly assistant: TextAssistant | undefined;
  readonly speech: SpeechInput | undefined;
  readonly contactsAllowed: boolean;
  private readonly phoneContacts: PhoneContactLookup | null;
  private readonly momoNetwork: { get(): MomoNetwork | null; set(network: MomoNetwork): void } | null;
  /** What to do once the person says which network they're on. */
  private afterNetwork: ((run: number, network: MomoNetwork) => Promise<void>) | null = null;
  private readonly myBank: { get(): string | null; set(id: string): void } | null;
  private readonly reminders: RemindersBackend | null;
  private readonly nameOf: () => string | null;
  private readonly menuActivity: MenuActivityBackend | null;
  private readonly spendLimits: SpendLimitsBackend | null;
  private readonly savingsGoals: SavingsGoalsBackend | null;
  private readonly debts: DebtsBackend | null;
  private readonly budgets: BudgetsBackend | null;
  private readonly susu: SusuBackend | null;
  private readonly moneyCheck: MoneyCheckBackend | null;
  private readonly wallet: WalletBackend | null;
  /** The Activity record for each menu hand-off, once the server has made it. */
  private readonly records = new WeakMap<UssdHandoff, Promise<string | null>>();
  /** What to do once the person says which bank they send from. */
  private afterBank: ((run: number, bank: UssdBank) => Promise<void>) | null = null;
  /** A send through MTN's menu waiting for the person to pick which contact they meant. */
  private ussdPick: { amount: Pesewas; reference: string | null } | null = null;
  readonly defaultAccountId: string | null;
  readonly ownPhone: string | null;
  readonly recipients: RecipientBook;
  /** Clarification choices: option id → number and the name the user expected. */
  private choices = new Map<string, { phone: GhanaPhone; expected: string | null }>();
  /** The rest of a several-request message, not started yet. */
  private queued: ValidatedIntent[] = [];
  /** The words of the request being handled, for a question handed to Insights. */
  private lastWords = "";
  /** Increases on every new run; older async work sees the change and stops. */
  private run = 0;
  /** sourceAccountId null: not chosen yet; the routes are compared once the recipient is known. */
  private draft: { amount: Pesewas; sourceAccountId: string | null; how: RouteChoice; payee: Payee | null; expected: string | null; note?: string | null; noteAsked?: boolean } | null = null;
  /** The routes compared for the current payment (ROUTE-001). */
  private routes: Route[] = [];
  /** Any linked account, to look up which network a number is on before the source is chosen. */
  private lookupAccountId: string | null = null;
  /** True while listening for a new amount with the card on screen. */
  private correcting = false;
  /** Names for the current source account (cached for the dossier). */
  private source: { account: string; provider: string; identifier: string } | null = null;

  constructor(options: SessionOptions = {}) {
    this.delay = options.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.stopAt = options.stopAt;
    this.gateway = options.gateway ?? new LocalGateway();
    this.assistant = options.assistant;
    this.speech = options.speech;
    this.contactsAllowed = options.contactsAllowed ?? true;
    this.phoneContacts = options.phoneContacts ?? null;
    this.momoNetwork = options.momoNetwork ?? null;
    this.myBank = options.myBank ?? null;
    this.reminders = options.reminders ?? null;
    this.nameOf = options.userName ?? (() => null);
    this.menuActivity = options.menuActivity ?? null;
    this.spendLimits = options.spendLimits ?? null;
    this.savingsGoals = options.savingsGoals ?? null;
    this.debts = options.debts ?? null;
    this.budgets = options.budgets ?? null;
    this.susu = options.susu ?? null;
    this.moneyCheck = options.moneyCheck ?? null;
    this.wallet = options.wallet ?? null;
    this.defaultAccountId = options.defaultAccountId ?? null;
    this.ownPhone = options.ownPhone ?? null;
    this.recipients = options.recipients ?? new RecipientBook();
    this.unavailable = new Set(options.unavailable ?? []);
    this.insights = options.insights;
    this.askReference = options.askReference === true;
    this.ussd = options.ussd === true;
  }
  private readonly askReference: boolean;
  private readonly ussd: boolean;
  /** Where to carry on once the reference question is answered. */
  private pendingNote: { payee: Payee; expected: string | null } | null = null;
  /** A send that was missing its amount or recipient: the next short answer ("20", "Ama") completes it. */
  private followUp: { words: string; missing: Array<"amount" | "recipient"> } | null = null;
  private readonly insights: SessionOptions["insights"];
  private readonly unavailable: ReadonlySet<"bills" | "cash" | "rules" | "bank">;

  // ---- subscription (for React's useSyncExternalStore) ------------------------

  getState = (): VoiceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<VoiceState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  // ---- actions ----------------------------------------------------------------

  setNextOutcome(outcome: MockOutcome): void {
    this.set({ nextOutcome: outcome });
  }

  /** Start listening to a demo phrase. Ignored while a payment is in progress. */
  start(sampleId: string): Promise<void> {
    const sample = SAMPLES.find((s) => s.id === sampleId);
    if (!sample || !["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      this.draft = null;
      this.queued = [];
      this.set({ ...initialState(this.state.nextOutcome), messages: this.state.messages });
      await this.enter(run, "listening", { language: sample.language, transcript: "" });

      for (const word of sample.utterance.split(" ")) {
        this.set({ transcript: this.state.transcript ? `${this.state.transcript} ${word}` : word });
        await this.wait(run, 140);
      }
      this.set({ messages: [...this.state.messages, { from: "user", text: sample.utterance }] });

      await this.enter(run, "processing");
      await this.wait(run, 700);

      // The AI's proposal is untrusted: the validator decides.
      const validated = validateIntent(sample.aiOutput, { accountIds: ACCOUNT_IDS });
      if (!validated.ok) return this.fail(run, "not_understood", true);
      const intent = validated.intent;
      if (intent.recipient === null || intent.amountMinor === null) return this.fail(run, "not_understood", true);
      await this.proceed(run, intent);
    });
  }

  /**
   * A typed request ("Send Ama 20 cedis"). The assistant service proposes a
   * draft; it is checked again here and the user confirms on the usual card.
   * Ignored while a payment is in progress, or when there is no assistant.
   */
  async ask(text: string): Promise<void> {
    const words = text.trim();
    // Asked while the last reply is still on its short pause: end the pause, never drop the request.
    if (words !== "" && this.state.phase === "speaking") await this.hurry();
    if (words !== "" && this.pendingNote && this.state.phase === "ready") {
      return this.guarded(async (run) => {
        this.set({ messages: [...this.state.messages, { from: "user", text: words }] });
        await this.answerNote(run, words);
      });
    }
    if (!this.assistant || words === "" || !["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    this.pendingNote = null;
    return this.guarded(async (run) => {
      this.draft = null;
      this.queued = [];
      // A send through MTN's menu waiting for yes or no stays until understand() has heard the answer.
      const ussdConfirm = this.state.ussdConfirm ?? null;
      this.set({ ...initialState(this.state.nextOutcome), ussdConfirm, messages: [...this.state.messages, { from: "user", text: words }] });
      await this.understand(run, words);
    });
  }

  /** Say something to the person that isn't an answer to their words (e.g. "I couldn't read that bill"). */
  say(text: string): Promise<void> {
    if (!["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      await this.speak(run, { kind: "chat", text }, "ready");
    });
  }

  /**
   * Phase 5: send a payment prepared offline. The draft goes through exactly the
   * steps a spoken or typed request does (registered name, fee, scam check, the
   * confirm card, the provider's prompt); nothing is skipped because it was
   * drafted earlier. words: what the conversation shows the user asked.
   */
  fromDraft(intent: ValidatedIntent, words: string): Promise<void> {
    if (!["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      this.draft = null;
      this.queued = [];
      this.set({ ...initialState(this.state.nextOutcome), messages: [...this.state.messages, { from: "user", text: words }] });
      await this.enter(run, "processing");
      await this.proceed(run, intent);
    });
  }

  /** True when the real microphone can be used (speech recognition and an assistant to understand it). */
  get canListen(): boolean {
    return this.speech?.available === true && this.assistant !== undefined;
  }

  /** True when the microphone listens in Twi (Khaya AI through our server). */
  get listensInTwi(): boolean {
    return this.speech?.language === "twi";
  }

  /**
   * Real microphone: listen for one request, show the words as they come,
   * then treat them exactly like a typed request. The app asks for consent
   * before the first call. Audio is never received or kept here, only text.
   */
  /**
   * `echo`: what the app is saying aloud right now (talking over it). Words that are only the app's
   * own voice heard back by the microphone are ignored, never treated as a request.
   */
  async listen(echo: string | null = null): Promise<void> {
    const speech = this.speech;
    if (!this.canListen || !speech) return;
    // Interrupting: a tap or a voice during a reply cuts the pause short and listens at once.
    if (this.state.phase === "speaking") await this.hurry();
    if (this.state.phase === "prepared") return this.listenForCorrection(speech, echo);
    if (!["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      this.draft = null;
      this.queued = [];
      const ussdConfirm = this.state.ussdConfirm ?? null; // still waiting for the spoken yes or no
      this.set({ ...initialState(this.state.nextOutcome), ussdConfirm, messages: this.state.messages });
      await this.enter(run, "listening", { transcript: "" });
      const heard = await speech.listen((partial) => {
        if (run === this.run && !(echo && isEcho(partial, echo))) this.set({ transcript: partial });
      });
      this.check(run);
      if (heard.ok && echo && isEcho(heard.text, echo)) return this.enter(run, "ready", { transcript: "" });
      // Listening over the reply and nothing (or only noise) was said: carry on quietly. Saying
      // "I didn't hear anything" would cut off the reply being read and stop the listening.
      if (echo && (!heard.ok ? heard.error !== "not_allowed" && heard.error !== "unsupported" : heard.confidence !== null && heard.confidence < MIN_CONFIDENCE)) return this.enter(run, "ready", { transcript: "" });
      if (!heard.ok) {
        if (heard.error === "aborted") return this.enter(run, "ready", { transcript: "" });
        return this.speak(run, { kind: "mic_problem", problem: heard.error }, "ready", { transcript: "" });
      }
      this.set({ transcript: "", messages: [...this.state.messages, { from: "user", text: heard.text }] });
      // PRD: ask for repetition when uncertain.
      if (heard.confidence !== null && heard.confidence < MIN_CONFIDENCE) return this.speak(run, { kind: "say_again" }, "ready", this.pendingNote ? { noteQuestion: true } : {});
      if (this.pendingNote) return this.answerNote(run, heard.text);
      await this.understand(run, heard.text);
    });
  }

  /** Listening while the card is showing: the card stays; Cancel only stops listening. */
  private listenForCorrection(speech: SpeechInput, echo: string | null = null): Promise<void> {
    return this.answerAfter(this.guarded(async (run) => {
      this.correcting = true;
      try {
        await this.enter(run, "listening", { transcript: "" });
        const heard = await speech.listen((partial) => {
          if (run === this.run && !(echo && isEcho(partial, echo))) this.set({ transcript: partial });
        });
        this.check(run);
        this.set({ transcript: "" });
        if (heard.ok && echo && isEcho(heard.text, echo)) return this.enter(run, "prepared");
        if (echo && (!heard.ok ? heard.error !== "not_allowed" && heard.error !== "unsupported" : heard.confidence !== null && heard.confidence < MIN_CONFIDENCE)) return this.enter(run, "prepared");
        if (!heard.ok) {
          if (heard.error === "aborted") return this.enter(run, "prepared");
          return this.speak(run, { kind: "mic_problem", problem: heard.error }, "prepared");
        }
        this.set({ messages: [...this.state.messages, { from: "user", text: heard.text }] });
        if (heard.confidence !== null && heard.confidence < MIN_CONFIDENCE) return this.speak(run, { kind: "say_again" }, "prepared");
        await this.applyCorrection(run, heard.text);
      } finally {
        this.correcting = false;
      }
    }));
  }

  /** "Yes" or "no" said or typed on the confirm card, acted on once the words are handled. */
  private answer: "yes" | "no" | null = null;
  private async answerAfter(done: Promise<void>): Promise<void> {
    await done;
    const answer = this.answer;
    this.answer = null;
    if (answer === null || this.state.phase !== "prepared") return;
    if (answer === "no") return this.cancel();
    const risk = this.state.prepared?.risk;
    // A serious warning needs the deliberate tick on the card; a spoken "yes" is not enough.
    if (risk?.level === "high" && !risk.acknowledged) return this.guarded((run) => this.speak(run, { kind: "tick_first" }, "prepared"));
    return this.confirm();
  }

  /** Words (typed or spoken) → the assistant's draft → checked again → the usual flow. */
  private async understand(run: number, words: string): Promise<void> {
    const assistant = this.assistant;
    if (!assistant) return;
    this.lastWords = words;
    // Never pass on anything that looks like a PIN, password or one-time code.
    if (mentionsSecret(words)) return this.speak(run, { kind: "secret_warning" }, "ready");
    // A send through MTN's menu waits for yes or no; a longer sentence is a new request instead.
    const pending = this.state.ussdConfirm;
    if (pending) {
      const answer = yesOrNo(words);
      if (answer === "yes") return this.startUssdSend(run, pending);
      if (answer === "no") return this.speak(run, { kind: "ussd_cancelled" }, "ready", { ussdConfirm: null });
      // A short reply that isn't a new request ("ok", "hmm", "wait") asks again; "buy 1GB data",
      // "my goals" or "call Mum" is a new request and replaces the waiting confirmation.
      if (words.trim().split(/\s+/).length <= 3 && !isNewRequest(words)) return this.speak(run, { kind: "ussd_confirm_again" }, "ready");
      this.set({ ussdConfirm: null });
    }
    // "Which bank?" → "GCB": remembered, and the waiting transfer carries on.
    const waitingBank = this.afterBank;
    const typedBank = waitingBank && words.trim().split(/\s+/).length <= 5 ? bankIn(words) : null;
    if (typedBank) return this.useBank(run, typedBank);
    this.afterBank = null;
    // "Which network?" → "Telecel": remembered, and the waiting request carries on.
    const waiting = this.afterNetwork;
    const named = networkIn(words);
    if (waiting && named && words.trim().split(/\s+/).length <= 4) return this.useNetwork(run, named);
    this.afterNetwork = null;
    // "My network is Telecel", "I use AT now": remembered for every menu from now on.
    if (named && this.momoNetwork && /\b(?:my\s+(?:network|momo|sim|line)\s+is|i(?:'m| am)\s+(?:on|using)|i\s+use|switch(?:ed)?\s+(?:me\s+)?to|change\s+(?:my\s+)?network\s+to)\b/i.test(words)) {
      this.momoNetwork.set(named);
      return this.speak(run, { kind: "network_set", network: named }, "ready");
    }
    // "Is this real?" or a pasted "you received…" text with scam signs: checked, never recorded as money in.
    const signs = momoScamSigns(words);
    if (asksIfReal(words) || (looksLikeScam(signs) && /\b(?:received|credited)\b/i.test(words))) return this.speak(run, { kind: "momo_scam_check", likely: looksLikeScam(signs), signs }, "ready");
    // A MoMo message pasted in ("Payment received for GHS 50.00 … Current Balance …"): read and kept.
    if (this.wallet && looksLikeMomoSms(words)) return this.walletPasted(run, words);
    // Low-balance alert: "tell me when my balance is below 20 cedis", "my balance alert".
    const alertAsk = this.wallet?.setAlert ? balanceAlertIn(words) : null;
    if (alertAsk) return this.alertWords(run, alertAsk);
    // "Same again": the last send from Activity, confirmed as usual.
    const again = this.menuActivity ? repeatIn(words) : null;
    if (again) return this.repeatLast(run, again.who);
    // Calling: "call Mum", "call 024 123 4567". The dialer opens with the number; nothing is dialled by itself.
    const call = callIn(words);
    if (call) return this.callWords(run, call);
    // "Did Kofi send me 200?": only the network's own MoMo messages count (fake texts never do).
    if (this.moneyCheck) {
      const asked = receivedIn(words);
      if (asked) return this.receivedWords(run, asked);
    }
    // Susu: "I pay 50 into my susu every week", "I paid my susu", "I got my susu money, 1000".
    if (this.susu) {
      const asked = susuIn(words);
      if (asked) return this.susuWords(run, asked);
    }
    // Category budgets: "set a 300 budget for food", "my budgets" (before the daily/weekly limits).
    if (this.budgets) {
      const asked = budgetIn(words);
      if (asked) return this.budgetWords(run, asked);
    }
    // Debts: "Ama owes me 50", "I owe Kofi 20", "Ama paid me back", "who owes me".
    if (this.debts) {
      const asked = debtIn(words);
      if (asked && (await this.debtWords(run, asked))) return;
    }
    // Savings goals: "save 500 for school fees by March", "I saved 50 for school fees", "my goals".
    if (this.savingsGoals) {
      const asked = goalIn(words);
      if (asked && (await this.goalWords(run, asked))) return;
    }
    // Spending limits: "don't let me spend more than 500 a day", "my limits", "remove my daily limit".
    if (this.spendLimits) {
      const asked = limitIn(words);
      if (asked) return this.limitWords(run, asked);
    }
    // Money reminders: "remind me to send Ama 50 every Friday", "my reminders", "stop reminder 2".
    if (this.reminders) {
      const handled = await this.reminderWords(run, words);
      if (handled) return;
    }
    const followUp = this.followUp;
    this.followUp = null;
    const topic = smallTalk(words);
    if (topic) {
      this.set({ language: soundsTwi(words) ? "tw" : "en" });
      if (topic === "capabilities") return this.speak(run, this.onlyTransfers(), "ready");
      // Real conversation ("how are you", "who made you") from the AI when it's on; greetings,
      // thanks and goodbyes stay instant.
      if (!["greeting", "thanks", "goodbye", "okay"].includes(topic) && (await this.chatReply(run, words))) return;
      const name = this.nameOf();
      return this.speak(run, { kind: "small_talk", topic, ...(name && topic !== "frustrated" && topic !== "okay" && topic !== "identity" ? { name } : {}) }, "ready");
    }
    const shortcut = this.ussd ? ussdShortcut(words) : null;
    if (shortcut) {
      this.set({ language: /[ɛɔ]/.test(words) ? "tw" : "en", ussd: null });
      return this.offerUssd(run, shortcut, null);
    }
    await this.enter(run, "processing");
    let answer = await assistant.interpret(words);
    this.check(run);
    // "Send money" → "How much, and to whom?" → "Ama 20": the answer completes the earlier request.
    if (followUp && answer.ok && gapsIn(answer) > 0) {
      const together = joinFollowUp(followUp, words);
      const joined = await assistant.interpret(together);
      this.check(run);
      if (joined.ok && gapsIn(joined) >= 0 && gapsIn(joined) < gapsIn(answer)) {
        answer = joined;
        this.lastWords = together;
      }
    }
    if (!answer.ok) {
      // Not understood as a money action: let the AI answer in its own words.
      if (answer.error === "assistant_unclear" && (await this.chatReply(run, words))) return;
      return this.speak(run, { kind: "assistant_error", error: answer.error }, "ready");
    }

    // A feature that isn't available yet is said so plainly, before any check of its details
    // (a rule asked for in real mode would otherwise read as "unclear").
    const drafts = answer.drafts ?? [answer.draft];
    if (this.unavailable.has("rules") && drafts.some((d) => typeof d === "object" && d !== null && RULE_INTENTS.has(String((d as { intent?: unknown }).intent)))) {
      return this.speak(run, { kind: "not_available_yet", feature: "rules" }, "ready");
    }
    // Every request is checked again here; if one fails, none is used.
    const intents: ValidatedIntent[] = [];
    for (const draft of drafts) {
      const validated = validateIntent(draftToRaw(draft), { accountIds: ACCOUNT_IDS });
      if (!validated.ok) return this.speak(run, { kind: "assistant_error", error: "assistant_unclear" }, "ready");
      intents.push(validated.intent);
    }
    const [first, ...rest] = intents;
    if (!first) return this.speak(run, { kind: "assistant_error", error: "assistant_unclear" }, "ready");
    this.set({ language: first.language });
    if (rest.length > 0) {
      // Say the plan first; then one at a time, each with its own confirmation and approval.
      this.queued = rest;
      this.set({ queue: rest.map(summarise), messages: [...this.state.messages, { from: "assistant", message: { kind: "plan", items: intents.map(summarise) } }] });
    }
    await this.handle(run, first);
  }

  /** One request: answer it, start the transfer, or hand over to the Bills screen. */
  private async handle(run: number, intent: ValidatedIntent): Promise<void> {
    // A handoff belongs to one request only.
    this.set({ handoff: null, cashHandoff: null, ruleHandoff: null, ruleControl: null, insightsHandoff: null, safetyHandoff: null, ussd: null, ussdConfirm: null });
    if (RULE_INTENTS.has(intent.intent) && this.unavailable.has("rules")) {
      return this.speak(run, { kind: "not_available_yet", feature: "rules" }, "ready");
    }
    if (intent.intent === "pause_automation" || intent.intent === "modify_automation") {
      // Existing rules: nothing changes here. The Automation screen asks the user to confirm.
      const r = intent.rule;
      const accountId = intent.intent === "modify_automation" ? (r?.sourceAccountId ?? intent.sourceAccountId) : intent.sourceAccountId;
      const control: RuleControl = {
        action: intent.intent === "modify_automation" ? "change" : (intent.ruleAction ?? "pause"),
        accountId: intent.ruleAction === "stop_all" ? null : accountId,
        accountName: intent.ruleAction === "stop_all" ? null : accountNameOf(accountId),
        changes:
          intent.intent === "modify_automation" && r
            ? { sourceAccountId: r.sourceAccountId, sourceName: accountNameOf(r.sourceAccountId), destinationAccountId: r.destinationAccountId, destinationName: accountNameOf(r.destinationAccountId), keep: r.keepMinor, dailyLimit: r.dailyLimitMinor }
            : null,
      };
      return this.speak(run, { kind: "rule_control", control }, "ready", { ruleControl: control });
    }
    if (intent.intent === "create_automation" && intent.rule) {
      // The assistant only drafts the rule; nothing is saved or switched on here.
      const r = intent.rule;
      const rule: RuleHandoff = {
        sourceAccountId: r.sourceAccountId,
        sourceName: accountNameOf(r.sourceAccountId),
        destinationAccountId: r.destinationAccountId,
        destinationName: accountNameOf(r.destinationAccountId),
        keep: r.keepMinor,
        dailyLimit: r.dailyLimitMinor,
      };
      return this.speak(run, { kind: "rule_handoff", rule }, "ready", { ruleHandoff: rule });
    }
    if (intent.intent === "balance_enquiry") return this.answerBalance(run, intent.sourceAccountId);
    if (intent.intent === "financial_summary") {
      const question = this.lastWords;
      const answer = this.insights ? await this.insights(question).catch(() => null) : null;
      this.check(run);
      if (answer) return this.speak(run, { kind: "insight_answer", text: answer }, "ready", { insightsHandoff: { question } });
      return this.speak(run, { kind: "insights_handoff" }, "ready", { insightsHandoff: { question } });
    }
    if (intent.intent === "fraud_report") return this.speak(run, { kind: "safety_handoff" }, "ready", { safetyHandoff: { report: true } });
    // "I sent money to the wrong number": only the network or bank can try to recover it.
    if (intent.intent === "transaction_dispute") return this.speak(run, { kind: "dispute_handoff" }, "ready", { safetyHandoff: { report: true } });
    // "Cancel that": stop, nothing is sent.
    if (intent.intent === "cancel_action") return this.cancel();
    if (intent.intent === "cash_out" || intent.intent === "cash_in") {
      // No partner: cash with an authorised agent of the person's own network, the safe way.
      if (this.unavailable.has("cash") && this.ussd) return this.offerUssd(run, intent.intent, null, undefined, { amount: intent.amountMinor });
      if (this.unavailable.has("cash")) return this.speak(run, { kind: "not_available_yet", feature: "cash" }, "ready");
      return this.speak(run, { kind: "cash_handoff", item: summarise(intent) }, "ready", { cashHandoff: { kind: intent.intent, amount: intent.amountMinor } });
    }
    if (intent.intent === "airtime_purchase" || intent.intent === "data_purchase" || intent.intent === "bill_payment") {
      if (this.unavailable.has("bills") && this.ussd) {
        if (intent.intent === "bill_payment") {
          // ECG, water, TV…: the network's own Pay Bill menu, with what to type shown on the card.
          const r = intent.recipient;
          if (intent.amountMinor !== null && (await this.overLimit(run, intent.amountMinor))) return;
          const biller = r?.type === "biller" ? billerLabel(r.biller_name) : null;
          // Checked first, like a send: the menu is filled in only after a yes (a misread or misheard number is caught here).
          return this.confirmUssdBill(run, { biller, account: r?.type === "biller" ? (r.customer_reference ?? null) : null, amount: intent.amountMinor });
        }
        if (intent.intent === "airtime_purchase") return this.ussdAirtime(run, intent);
        return this.offerUssd(run, "data", null, undefined, undefined, bundleChoice(this.lastWords));
      }
      if (this.unavailable.has("bills")) return this.speak(run, { kind: "not_available_yet", feature: "bills" }, "ready");
      return this.speak(run, { kind: "bill_handoff", item: summarise(intent) }, "ready", { handoff: this.handoffFor(intent) });
    }
    if (intent.intent !== "money_transfer") {
      // A question or chat ("What's the capital of Ghana?", "How do I save for school fees?"):
      // the AI answers it in the person's language. The list of what the app can do only if it can't.
      if (intent.intent === "help_request" && (await this.chatReply(run, this.lastWords))) return;
      return this.speak(run, this.onlyTransfers(), "ready");
    }
    const missing: Array<"amount" | "recipient" | "bank" | "account_number"> = [];
    if (intent.amountMinor === null) missing.push("amount");
    if (intent.recipient === null) missing.push("recipient");
    // REC-07: a bank transfer needs the bank and the account number; the app asks rather than guessing.
    const r = intent.recipient;
    // Real mode pays mobile money numbers only: say so first, before asking for any bank details.
    if (r?.type === "bank_account" && this.unavailable.has("bank")) {
      // No partner: the person's own bank's USSD menu (bank to bank by GIP), with what to type shown.
      if (!this.myBank || !this.ussd) return this.speak(run, { kind: "not_available_yet", feature: "bank" }, "ready");
      const words = this.lastWords;
      const toBank = (r.bank_code ? bankById(r.bank_code) : null) ?? bankIn(words.replace(/\bfrom\s+(?:my\s+)?[\w ]+?(?=\s+(?:to|into)\b|$)/i, " "));
      const account = r.account_number ? checkAccountNumber(r.account_number) : { ok: false as const };
      const need: Array<"amount" | "bank" | "account_number"> = [];
      if (intent.amountMinor === null) need.push("amount");
      if (!toBank) need.push("bank");
      if (!account.ok) need.push("account_number");
      if (need.length > 0 || !toBank || !account.ok || intent.amountMinor === null) return this.speak(run, { kind: "need_details", missing: need }, "ready");
      const transfer = { toBank: toBank.name, account: account.accountNumber, amount: intent.amountMinor };
      if (await this.overLimit(run, intent.amountMinor)) return;
      return this.withBank(run, (rr, bank) => this.offerBank(rr, bank, transfer));
    }
    if (r?.type === "bank_account") {
      if (!r.bank_code || !bankNamed(r.bank_code)) missing.push("bank");
      if (!r.account_number || !checkAccountNumber(r.account_number).ok) missing.push("account_number");
    }
    if (missing.length > 0) {
      const simple = missing.filter((m): m is "amount" | "recipient" => m === "amount" || m === "recipient");
      if (simple.length === missing.length && this.queued.length === 0) this.followUp = { words: this.lastWords, missing: simple };
      return this.speak(run, { kind: "need_details", missing }, "ready");
    }
    await this.proceed(run, intent);
  }

  /** The next request from the same message. Allowed once the current one is finished. */
  next(): Promise<void> {
    if (this.queued.length === 0 || !["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      const [intent, ...rest] = this.queued;
      this.queued = rest;
      this.draft = null;
      this.set({ ...initialState(this.state.nextOutcome), messages: this.state.messages, language: this.state.language, queue: rest.map(summarise) });
      await this.handle(run, intent!);
    });
  }

  /** Leave out the next request. */
  skipNext(): void {
    if (this.queued.length === 0 || !["ready", "success", "failure"].includes(this.state.phase)) return;
    this.queued = this.queued.slice(1);
    this.set({ queue: this.queued.map(summarise) });
  }

  /** What the Bills screen needs from an airtime, data or bill request. Contacts are matched here, on the device. */
  private handoffFor(intent: ValidatedIntent): BillHandoff {
    const r = intent.recipient;
    let reference: string | null = null;
    if (r?.type === "phone_number") reference = r.national;
    else if (r?.type === "self") reference = this.ownPhone;
    else if (r?.type === "contact_name" && this.contactsAllowed) {
      const matches = matchContacts(r.name);
      const phone = matches.length === 1 ? normalizeGhanaPhone(matches[0]!.phone) : null;
      if (phone?.ok) reference = phone.phone.national;
    } else if (r?.type === "biller") reference = r.customer_reference ?? null;
    return {
      category: intent.intent === "airtime_purchase" ? "airtime" : intent.intent === "data_purchase" ? "data" : null,
      billerWords: r?.type === "biller" ? r.biller_name : null,
      reference,
      amount: intent.amountMinor,
      cheapest: intent.sourcePreference === "cheapest" && intent.sourceAccountId === null,
    };
  }

  /**
   * "What's my balance?": read-only, nothing to confirm. One account if the
   * user named one; otherwise all of them, with a total over those that answered.
   */
  private async answerBalance(run: number, accountId: string | null): Promise<void> {
    const all = await this.gateway.balances();
    this.check(run);
    const named = accountId ? all.filter((b) => b.accountId === accountId) : [];
    const lines = (named.length > 0 ? named : all).map((b) => ({ name: b.name, available: b.available }));
    if (lines.length === 0) {
      // "My GCB balance": the bank's own menu. Otherwise the mobile money menu.
      const bank = this.myBank && this.ussd ? bankIn(this.lastWords) : null;
      if (bank) return this.offerBank(run, bank, null);
      // Wallet linked: the balance from the network's latest message, with its time. "…live", "…with MTN"
      // or "…right now" asks the network's own menu instead.
      if (!/\b(?:live|right\s+now|menu|with\s+(?:mtn|telecel|at))\b/i.test(this.lastWords) && (await this.walletBalance(run))) return;
      return this.ussd ? this.offerUssd(run, "balance", null) : this.speak(run, { kind: "no_accounts" }, "ready");
    }
    const known = lines.flatMap((l) => (l.available === null ? [] : [l.available]));
    const total = lines.length > 1 && known.length > 0 ? known.reduce((a, b) => add(a, b)) : null;
    await this.speak(run, { kind: "balances", lines, total }, "ready");
  }

  /** From a checked transfer intent (amount and recipient present): find the person, then prepare. */
  private async proceed(run: number, intent: ValidatedIntent): Promise<void> {
    if (intent.recipient === null || intent.amountMinor === null) return this.fail(run, "not_understood", true);
    if (intent.sourceAccountId !== null) return this.findRecipient(run, intent, intent.sourceAccountId, "named");
    // "Whichever account charges the lowest fee": compared once the recipient is known; the card and
    // the spoken summary say which account it is, before the user confirms.
    if (intent.sourcePreference === "cheapest") {
      const balances = await this.gateway.balances();
      this.check(run);
      if (balances.length === 0) return this.ussd ? this.ussdSend(run, intent) : this.speak(run, { kind: "no_accounts" }, "ready");
      this.lookupAccountId = balances[0]?.accountId ?? null;
      return this.findRecipient(run, intent, null, "cheapest");
    }

    // No account named: the user's default (shown on the card, and changeable), or ask once the
    // recipient is known, with each account's fee (ROUTE-001). Never pick one silently.
    const balances = await this.gateway.balances();
    this.check(run);
    // Nothing to send from yet: in real mode before a payment partner, the person's own MTN menu;
    // otherwise say how to add an account, not "the provider is unavailable".
    if (balances.length === 0) return this.ussd ? this.ussdSend(run, intent) : this.speak(run, { kind: "no_accounts" }, "ready");
    this.lookupAccountId = balances[0]?.accountId ?? null;
    if (this.defaultAccountId && balances.some((b) => b.accountId === this.defaultAccountId)) {
      return this.findRecipient(run, intent, this.defaultAccountId, "default");
    }
    await this.findRecipient(run, intent, null, "chosen");
  }

  /** Open the person's MTN menu: the card shows the code, the details to type and MTN's steps. */
  private offerUssd(run: number, purpose: UssdPurpose, send: UssdHandoff["send"], bill?: UssdHandoff["bill"], cash?: UssdHandoff["cash"], choice: string[] = []): Promise<void> {
    return this.withNetwork(run, (r, network) => {
      if (!ussdAvailable(purpose, network)) return this.speak(r, { kind: "ussd_not_on_network", purpose, network }, "ready");
      const handoff: UssdHandoff = { code: ussdCode(purpose, network), purpose, send, ...(bill ? { bill } : {}), ...(cash ? { cash } : {}), ...(network !== "mtn" ? { network } : {}), ...(choice.length ? { choice } : {}) };
      return this.speak(r, { kind: "ussd", handoff }, "ready", { ussd: handoff });
    });
  }

  /** The person's own bank's USSD menu: a transfer (what to type shown) or the balance. */
  private offerBank(run: number, bank: UssdBank, transfer: NonNullable<UssdHandoff["bank"]>["transfer"]): Promise<void> {
    const handoff: UssdHandoff = { code: bank.code, purpose: transfer ? "bank_send" : "bank_balance", send: null, bank: { id: bank.id, name: bank.name, source: bank.source, transfer } };
    return this.speak(run, { kind: "ussd", handoff }, "ready", { ussd: handoff });
  }

  /** The bank to send from: named after "from" in the request, else remembered, else ask once. */
  private withBank(run: number, then: (run: number, bank: UssdBank) => Promise<void>): Promise<void> {
    const from = /\bfrom\s+(?:my\s+)?(.+?)(?=\s+(?:to|into)\b|$)/i.exec(this.lastWords)?.[1];
    const named = from ? bankIn(from) : null;
    if (named) this.myBank?.set(named.id);
    const saved = this.myBank?.get();
    const bank = named ?? (saved ? bankById(saved) : null);
    if (bank) return then(run, bank);
    this.afterBank = then;
    return this.speak(run, { kind: "which_bank" }, "ready", { bankQuestion: true });
  }

  /** The person tapped or typed their bank: remembered, and the waiting transfer carries on. */
  chooseBank(id: string): Promise<void> {
    const bank = bankById(id);
    if (!bank || !this.afterBank || !["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: bank.name }], bankQuestion: false });
      await this.useBank(run, bank);
    });
  }

  private useBank(run: number, bank: UssdBank): Promise<void> {
    this.myBank?.set(bank.id);
    const then = this.afterBank;
    this.afterBank = null;
    return then ? then(run, bank) : Promise.resolve();
  }

  /** A bill through the network's Pay Bill menu: confirmed first, like a send. */
  private confirmUssdBill(run: number, bill: NonNullable<UssdHandoff["bill"]>): Promise<void> {
    return this.withNetwork(run, (r, network) => {
      if (!ussdAvailable("bill", network)) return this.speak(r, { kind: "ussd_not_on_network", purpose: "bill", network }, "ready");
      const handoff: UssdHandoff = { code: ussdCode("bill", network), purpose: "bill", send: null, bill, ...(network !== "mtn" ? { network } : {}) };
      return this.speak(r, { kind: "ussd_confirm", handoff }, "ready", { ussdConfirm: handoff });
    });
  }

  /**
   * Airtime with MoMo ("buy 5 cedis airtime", "…for 024 123 4567"): confirmed first, then the
   * phone goes through the network's menu with the amount and number, and stops at the PIN.
   */
  private async ussdAirtime(run: number, intent: ValidatedIntent): Promise<void> {
    if (intent.amountMinor === null) return this.speak(run, { kind: "need_details", missing: ["amount"] }, "ready");
    const r = intent.recipient;
    let national = r?.type === "phone_number" ? r.national : null;
    // "Buy 5 cedis airtime for Ama": a saved recipient, else the phone's contacts (and SIM).
    if (r?.type === "contact_name") {
      const saved = this.recipients.byNickname(r.name) ?? this.recipients.saved().find((s) => s.registeredName.toLowerCase() === r.name.trim().toLowerCase()) ?? null;
      national = saved?.national ?? null;
      if (national === null) {
        const found = await this.searchContacts(r.name);
        this.check(run);
        if (found?.status === "no_permission") return this.speak(run, { kind: "contacts_denied", name: r.name }, "ready");
        if (found?.matches.length === 1) national = found.matches[0]!.national;
        else if (found?.status === "ok" && found.matches.length === 0) return this.speak(run, { kind: "contact_not_found", name: r.name }, "ready");
      }
      if (national === null) return this.speak(run, { kind: "ussd_need_number" }, "ready");
    }
    if (await this.overLimit(run, intent.amountMinor)) return;
    const airtime = { amount: intent.amountMinor, national };
    const repeatOf = await this.sameRecently("airtime", national, intent.amountMinor);
    this.check(run);
    return this.withNetwork(run, (r2, network) => {
      const handoff: UssdHandoff = { code: ussdCode("airtime", network), purpose: "airtime", send: null, airtime, ...(network !== "mtn" ? { network } : {}), ...(repeatOf !== null ? { repeatOf } : {}) };
      return this.speak(r2, { kind: "ussd_confirm", handoff }, "ready", { ussdConfirm: handoff });
    });
  }

  /**
   * Duplicate protection (PRD §7.5): the same kind of payment, to the same number, for the same
   * amount, started in the last 15 minutes and not known to have failed. Minutes ago, or null.
   */
  private async sameRecently(kind: "send" | "airtime", to: string | null, amount: number): Promise<number | null> {
    if (!this.menuActivity) return null;
    const list = await this.menuActivity.list().catch(() => null);
    const now = Date.now();
    const same = (list ?? []).find(
      (m) => m.kind === kind && m.amount_minor === amount && (m.counterparty ?? null) === to && m.status !== "failed" && now - Date.parse(m.created_at) < 15 * 60_000,
    );
    return same ? Math.max(1, Math.round((now - Date.parse(same.created_at)) / 60_000)) : null;
  }

  /** A send through the person's own network's menu: confirmed first, before anything is dialled. */
  private async confirmUssdSend(run: number, send: NonNullable<UssdHandoff["send"]>): Promise<void> {
    if (await this.overLimit(run, send.amount)) return;
    const repeatOf = await this.sameRecently("send", send.national, send.amount);
    this.check(run);
    return this.withNetwork(run, (r, network) => {
      const handoff: UssdHandoff = { code: ussdCode("send", network), purpose: "send", send, ...(network !== "mtn" ? { network } : {}), ...(repeatOf !== null ? { repeatOf } : {}) };
      return this.speak(r, { kind: "ussd_confirm", handoff }, "ready", { ussdConfirm: handoff });
    });
  }

  /**
   * The network to use: one named in the request ("…with Telecel", remembered from then on), else
   * the one remembered on this phone, else ask once. Never guessed from a phone number.
   */
  private withNetwork(run: number, then: (run: number, network: MomoNetwork) => Promise<void>): Promise<void> {
    if (!this.momoNetwork) return then(run, "mtn");
    const named = networkIn(this.lastWords);
    if (named) this.momoNetwork.set(named);
    const network = named ?? this.momoNetwork.get();
    if (network) return then(run, network);
    this.afterNetwork = then;
    return this.speak(run, { kind: "which_network" }, "ready", { networkQuestion: true });
  }

  /**
   * How a menu hand-off ended: from the network's own message (Android app) or from the person.
   * Kept in Activity. False if it isn't recorded (no server, or a menu that moves no money).
   */
  async reportMenu(handoff: UssdHandoff, status: Exclude<MenuStatus, "started">, by: "network" | "person", text?: string | null): Promise<boolean> {
    const id = await (this.records.get(handoff) ?? Promise.resolve(null));
    return id && this.menuActivity ? this.menuActivity.finish(id, status, by, text) : false;
  }

  /** Whether this hand-off is kept in Activity (so the card can ask how it went). */
  recordsMenu(handoff: UssdHandoff): boolean {
    return this.records.has(handoff);
  }

  /** What the person asked to be called, or null. */
  userName(): string | null {
    return this.nameOf();
  }

  /** The AI's conversational answer, said in its language; false when there isn't one. */
  private async chatReply(run: number, words: string): Promise<boolean> {
    const chat = this.assistant?.chat?.bind(this.assistant);
    if (!chat || !words.trim()) return false;
    // Only earlier conversation (a question and the AI's answer to it): money requests stay out,
    // so "how can I save?" isn't answered about the transfer asked for a moment ago.
    const earlier = this.state.messages.slice(0, -1);
    const history: Array<{ from: "user" | "assistant"; text: string }> = [];
    earlier.forEach((m, i) => {
      const next = earlier[i + 1];
      if (m.from === "user" && next?.from === "assistant" && next.message.kind === "chat") {
        history.push({ from: "user", text: m.text }, { from: "assistant", text: next.message.text });
      }
    });
    history.splice(0, Math.max(0, history.length - 6));
    const asked = soundsTwi(words) ? "tw" : this.state.language === "mixed" ? "mixed" : undefined;
    await this.enter(run, "processing");
    const answer = await chat(words, history, asked, this.nameOf());
    this.check(run);
    if (!answer) return false;
    this.set({ language: answer.language });
    await this.speak(run, { kind: "chat", text: answer.reply }, "ready");
    return true;
  }

  /** "What can you do?": in real mode before partners, with the menus of the person's own network. */
  private onlyTransfers(): AssistantMessage {
    const network = this.momoNetwork?.get() ?? null;
    return { kind: "only_transfers", limited: this.unavailable.has("bills"), ...(network && network !== "mtn" ? { network } : {}) };
  }

  /** A payment that would go over a limit the person set is stopped, and said so. True: stopped. */
  private async overLimit(run: number, amount: Pesewas): Promise<boolean> {
    if (!this.spendLimits) return false;
    const over = await this.spendLimits.check(amount);
    this.check(run);
    if (!over) return false;
    await this.speak(run, { kind: "over_limit", period: over.period, max: pesewas(over.max_minor), spent: pesewas(over.spent_minor), amount }, "ready");
    return true;
  }

  /**
   * The phone's contacts (and SIM) for a name. Family words are searched the way people save them:
   * "mum" also finds "Mummy", "Mother" or "Maame". Undefined when there's no phone book here.
   */
  private async searchContacts(name: string): Promise<{ status: "ok" | "no_permission" | "unavailable"; matches: PhoneContactMatch[] } | undefined> {
    if (!this.phoneContacts) return undefined;
    const bare = name.trim().toLowerCase().replace(/^(?:my|me|wo)\s+/, "").replace(/'s$/, "");
    const asSaid = name.trim().replace(/^(?:my|me|wo)\s+/i, "");
    const words = isRelation(bare) ? (RELATION_NAMES.find((g) => g.includes(bare)) ?? [bare]) : [asSaid];
    const matches: PhoneContactMatch[] = [];
    let status: "ok" | "no_permission" | "unavailable" = "unavailable";
    for (const w of words) {
      const found = await this.phoneContacts(w);
      if (found.status === "no_permission") return { status: "no_permission", matches: [] };
      if (found.status === "ok") status = "ok";
      matches.push(...found.matches);
    }
    return { status, matches: uniqueContacts(matches) };
  }

  private async repeatLast(run: number, who: string | null): Promise<void> {
    const list = (await this.menuActivity!.list().catch(() => null)) ?? [];
    this.check(run);
    let national: string | null = null;
    if (who) {
      const digits = who.replace(/[\s-]/g, "");
      const phone = /^\+?\d{9,13}$/.test(digits) ? normalizeGhanaPhone(digits) : null;
      const saved = this.recipients.byNickname(who) ?? this.recipients.saved().find((s) => s.registeredName.toLowerCase() === who.toLowerCase()) ?? null;
      national = phone?.ok ? phone.phone.national : (saved?.national ?? null);
      if (!national) return this.speak(run, { kind: "repeat_none", who }, "ready");
    }
    // Newest first; a send that failed isn't repeated.
    const last = [...list]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .find((m) => m.kind === "send" && m.status !== "failed" && m.amount_minor !== null && m.counterparty !== null && (national === null || m.counterparty === national));
    if (!last) return this.speak(run, { kind: "repeat_none", who }, "ready");
    return this.confirmUssdSend(run, { amount: pesewas(last.amount_minor!), national: last.counterparty!, reference: last.reference });
  }

  private async alertWords(run: number, ask: NonNullable<ReturnType<typeof balanceAlertIn>>): Promise<void> {
    const w = this.wallet!;
    if ("set" in ask) {
      const r = await w.setAlert!(ask.set);
      this.check(run);
      return this.speak(run, r ? { kind: "balance_alert_set", min: pesewas(ask.set), linked: r.linked } : { kind: "wallet_not_read", reason: "unreachable" }, "ready");
    }
    if ("remove" in ask) {
      const ok = await w.removeAlert!();
      this.check(run);
      return this.speak(run, { kind: "balance_alert_removed", found: ok }, "ready");
    }
    const min = await w.alert!();
    this.check(run);
    if (min === undefined) return this.speak(run, { kind: "wallet_not_read", reason: "unreachable" }, "ready");
    return this.speak(run, { kind: "balance_alert_show", min: min === null ? null : pesewas(min) }, "ready");
  }

  private async walletPasted(run: number, words: string): Promise<void> {
    await this.enter(run, "processing");
    const r = await this.wallet!.add([{ body: words, source: "pasted", network: this.momoNetwork?.get() ?? null }]);
    this.check(run);
    if (!r) return this.speak(run, { kind: "wallet_not_read", reason: "unreachable" }, "ready");
    const m = r.messages[0];
    if (!m) return this.speak(run, { kind: "wallet_not_read", reason: r.duplicate ? "duplicate" : "unclear" }, "ready");
    return this.speak(run, { kind: "wallet_recorded", network: m.network, direction: m.direction, amount: pesewas(m.amount_minor), counterparty: m.counterparty, balance: m.balance_minor === null ? null : pesewas(m.balance_minor) }, "ready");
  }

  /** The balance from the network's latest message, when the wallet is linked (said with its time). */
  private async walletBalance(run: number): Promise<boolean> {
    if (!this.wallet) return false;
    const w = await this.wallet.get();
    this.check(run);
    const items = (w?.networks ?? []).flatMap((n) => (n.balance_minor !== null && n.as_of ? [{ network: n.network, balance: pesewas(n.balance_minor), asOf: n.as_of }] : []));
    if (items.length === 0) return false;
    await this.speak(run, { kind: "wallet_balance", items }, "ready");
    return true;
  }

  /** Someone to call: a number said, a saved recipient, or one of the phone's contacts (Android app). */
  private async callWords(run: number, call: NonNullable<ReturnType<typeof callIn>>): Promise<void> {
    if ("national" in call) return this.speak(run, { kind: "call", name: null, national: call.national }, "ready", { call: { national: call.national, name: null } });
    const words = call.name.toLowerCase();
    const bare = words.replace(/^(?:my|me|wo)\s+/, "");
    const saved = this.recipients.byNickname(call.name) ?? this.recipients.byNickname(bare) ?? this.recipients.saved().find((s) => s.registeredName.toLowerCase() === bare) ?? null;
    if (saved) return this.speak(run, { kind: "call", name: saved.nickname ?? saved.registeredName, national: saved.national }, "ready", { call: { national: saved.national, name: saved.nickname ?? saved.registeredName } });
    if (this.phoneContacts) {
      const found = (await this.searchContacts(bare))!;
      this.check(run);
      if (found.status === "no_permission") return this.speak(run, { kind: "contacts_denied", name: call.name }, "ready");
      if (found.status === "ok") {
        const people = uniqueContacts(found.matches);
        if (people.length === 1) return this.speak(run, { kind: "call", name: people[0]!.name, national: people[0]!.national }, "ready", { call: { national: people[0]!.national, name: people[0]!.name } });
        if (people.length > 1) return this.speak(run, { kind: "call_choose", name: call.name, people: people.slice(0, 4).map((p) => p.name) }, "ready");
      }
    }
    return this.speak(run, { kind: "call_need_number", name: call.name }, "ready");
  }

  /** Savings goals. False: an "add 50 to X" whose X is no goal (handled as an ordinary request). */
  private async goalWords(run: number, asked: NonNullable<ReturnType<typeof goalIn>>): Promise<boolean> {
    const backend = this.savingsGoals!;
    const now = new Date();
    if ("create" in asked) {
      const r = await backend.create(asked.create.name, asked.create.targetMinor, asked.create.dueOn);
      this.check(run);
      if ("error" in r) return this.speak(run, { kind: "goal_error", error: r.error }, "ready").then(() => true);
      const week = perWeek(r.goal, now);
      await this.speak(run, { kind: "goal_set", name: r.goal.name, target: pesewas(r.goal.target_minor), dueOn: r.goal.due_on, perWeek: week === null ? null : pesewas(week), updated: r.updated }, "ready");
      return true;
    }
    const goals = await backend.list();
    this.check(run);
    if (goals === null) return this.speak(run, { kind: "goal_error", error: "unreachable" }, "ready").then(() => true);
    if ("list" in asked) {
      await this.speak(run, { kind: "goal_list", items: goals.map((g) => ({ name: g.name, saved: pesewas(g.saved_minor), target: pesewas(g.target_minor), dueOn: g.due_on })) }, "ready");
      return true;
    }
    const name = "remove" in asked ? asked.remove : asked.add.name;
    const goal = findGoal(goals, name);
    if (!goal) {
      // "add 50 to Ama": not about a goal at all, unless the words said goal or savings.
      if ("add" in asked && !/goal|savings?|saved|aside/i.test(this.lastWords)) return false;
      await this.speak(run, { kind: "goal_unknown", name }, "ready");
      return true;
    }
    if ("remove" in asked) {
      const ok = await backend.remove(goal.id);
      this.check(run);
      await this.speak(run, ok ? { kind: "goal_removed", name: goal.name } : { kind: "goal_error", error: "unreachable" }, "ready");
      return true;
    }
    const r = await backend.add(goal.id, asked.add.amountMinor);
    this.check(run);
    if ("error" in r) return this.speak(run, { kind: "goal_error", error: r.error }, "ready").then(() => true);
    const week = perWeek(r.goal, now);
    await this.speak(run, { kind: "goal_progress", name: r.goal.name, change: pesewas(asked.add.amountMinor), saved: pesewas(r.goal.saved_minor), target: pesewas(r.goal.target_minor), perWeek: week === null ? null : pesewas(week) }, "ready");
    return true;
  }

  private async receivedWords(run: number, asked: NonNullable<ReturnType<typeof receivedIn>>): Promise<void> {
    const r = await this.moneyCheck!.received(asked.name, asked.amountMinor);
    this.check(run);
    if (r === null) return this.speak(run, { kind: "debt_error", error: "unreachable" }, "ready");
    if (r.matches.length > 0)
      return this.speak(
        run,
        { kind: "received_yes", mistake: asked.mistake, items: r.matches.slice(0, 3).map((m) => ({ network: m.network, amount: pesewas(m.amount_minor), from: m.counterparty, at: m.message_at, txnId: m.txn_id, pasted: m.source === "pasted" })) },
        "ready",
      );
    return this.speak(run, { kind: "received_no", name: asked.name, amount: asked.amountMinor === null ? null : pesewas(asked.amountMinor), linked: r.linked, mistake: asked.mistake }, "ready");
  }

  private async budgetWords(run: number, asked: NonNullable<ReturnType<typeof budgetIn>>): Promise<void> {
    const backend = this.budgets!;
    const view = (b: { category: string; max_minor: number; spent_minor: number }) => ({ category: b.category, max: pesewas(b.max_minor), spent: pesewas(b.spent_minor) });
    if ("set" in asked) {
      const b = await backend.set(asked.set.category, asked.set.maxMinor);
      this.check(run);
      if (!b) return this.speak(run, { kind: "debt_error", error: "unreachable" }, "ready");
      return this.speak(run, { kind: "budget_set", ...view(b) }, "ready");
    }
    if ("remove" in asked) {
      const ok = await backend.remove(asked.remove);
      this.check(run);
      return this.speak(run, { kind: "budget_removed", category: asked.remove, found: ok }, "ready");
    }
    const all = await backend.list();
    this.check(run);
    if (!all) return this.speak(run, { kind: "debt_error", error: "unreachable" }, "ready");
    return this.speak(run, { kind: "budget_list", items: all.map(view) }, "ready");
  }

  private async susuWords(run: number, asked: NonNullable<ReturnType<typeof susuIn>>): Promise<void> {
    const backend = this.susu!;
    const unreachable = () => this.speak(run, { kind: "debt_error", error: "unreachable" }, "ready");
    if ("start" in asked) {
      const r = await backend.start(asked.start.name, asked.start.amountMinor, asked.start.frequency, asked.start.collector);
      this.check(run);
      if (!r) return unreachable();
      return this.speak(run, { kind: "susu_started", name: r.susu.name, amount: pesewas(r.susu.amount_minor), frequency: r.susu.frequency, collector: r.susu.collector, updated: r.updated }, "ready");
    }
    const all = await backend.list();
    this.check(run);
    if (!all) return unreachable();
    if ("list" in asked)
      return this.speak(run, { kind: "susu_list", items: all.map((g) => ({ name: g.name, amount: pesewas(g.amount_minor), frequency: g.frequency, paidIn: pesewas(g.paid_in_minor), count: g.contributions, paidOut: g.paid_out_minor === null ? null : pesewas(g.paid_out_minor) })) }, "ready");
    const which = "paid" in asked ? asked.paid.which : "payout" in asked ? asked.payout.which : asked.remove;
    const g: Susu | null = findSusu(all, which);
    if (!g) return this.speak(run, { kind: "susu_which", names: all.map((x) => x.name) }, "ready");
    if ("remove" in asked) {
      const ok = await backend.remove(g.id);
      this.check(run);
      return ok ? this.speak(run, { kind: "susu_removed", name: g.name }, "ready") : unreachable();
    }
    if ("payout" in asked) {
      const r = await backend.payout(g.id, asked.payout.amountMinor);
      this.check(run);
      return r ? this.speak(run, { kind: "susu_payout", name: r.name, amount: pesewas(asked.payout.amountMinor), paidIn: pesewas(r.paid_in_minor) }, "ready") : unreachable();
    }
    const amount = asked.paid.amountMinor ?? g.amount_minor;
    const r = await backend.contribute(g.id, amount);
    this.check(run);
    return r ? this.speak(run, { kind: "susu_paid", name: r.name, paid: pesewas(amount), total: pesewas(r.paid_in_minor), count: r.contributions }, "ready") : unreachable();
  }

  /** Debts. False: a "Ama paid me 20" with no record for Ama (handled as an ordinary request). */
  private async debtWords(run: number, asked: NonNullable<ReturnType<typeof debtIn>>): Promise<boolean> {
    const backend = this.debts!;
    const left = (d: { amount_minor: number; paid_minor: number }) => pesewas(d.amount_minor - d.paid_minor);
    if ("create" in asked) {
      const r = await backend.create(asked.create.name, asked.create.direction, asked.create.amountMinor);
      this.check(run);
      if ("error" in r) return this.speak(run, { kind: "debt_error", error: r.error }, "ready").then(() => true);
      await this.speak(run, { kind: "debt_set", name: r.debt.name, owedToMe: r.debt.direction === "owed_to_me", amount: pesewas(asked.create.amountMinor), total: left(r.debt), added: r.added }, "ready");
      return true;
    }
    const all = await backend.list();
    this.check(run);
    if (all === null) return this.speak(run, { kind: "debt_error", error: "unreachable" }, "ready").then(() => true);
    if ("list" in asked) {
      const of = (dir: "owed_to_me" | "i_owe") => all.open.filter((d) => d.direction === dir).map((d) => ({ name: d.name, left: left(d) }));
      await this.speak(run, { kind: "debt_list", which: asked.list, owedToMe: of("owed_to_me"), iOwe: of("i_owe") }, "ready");
      return true;
    }
    const name = "remove" in asked ? asked.remove : asked.pay.name;
    const direction = "pay" in asked ? asked.pay.direction : undefined;
    const debt = findDebt(all.open, name, direction);
    if (!debt) {
      // "Ama paid me 20" with nothing written down for Ama: not about a debt (a sale, a gift...).
      if ("pay" in asked) return false;
      await this.speak(run, { kind: "debt_unknown", name, owedToMe: null }, "ready");
      return true;
    }
    if ("remove" in asked) {
      const ok = await backend.remove(debt.id);
      this.check(run);
      await this.speak(run, ok ? { kind: "debt_removed", name: debt.name } : { kind: "debt_error", error: "unreachable" }, "ready");
      return true;
    }
    const r = await backend.pay(debt.id, asked.pay.amountMinor ?? debt.amount_minor - debt.paid_minor);
    this.check(run);
    if ("error" in r) return this.speak(run, { kind: "debt_error", error: r.error }, "ready").then(() => true);
    await this.speak(run, { kind: "debt_paid", name: r.debt.name, owedToMe: r.debt.direction === "owed_to_me", paid: pesewas(r.paid_minor), left: left(r.debt) }, "ready");
    return true;
  }

  private async limitWords(run: number, asked: NonNullable<ReturnType<typeof limitIn>>): Promise<void> {
    const backend = this.spendLimits!;
    if ("set" in asked) {
      const ok = await backend.set(asked.set.period, asked.set.maxMinor);
      this.check(run);
      return this.speak(run, ok ? { kind: "limit_set", period: asked.set.period, max: pesewas(asked.set.maxMinor) } : { kind: "reminder_failed", error: "unreachable" }, "ready");
    }
    if ("remove" in asked) {
      const periods = asked.remove === "all" ? (["day", "week", "month"] as const) : [asked.remove];
      let removed = 0;
      for (const p of periods) if (await backend.remove(p)) removed++;
      this.check(run);
      return this.speak(run, { kind: "limit_removed", count: removed }, "ready");
    }
    const list = await backend.list();
    this.check(run);
    return this.speak(run, list ? { kind: "limit_list", items: list.map((l) => ({ period: l.period, max: pesewas(l.max_minor), spent: pesewas(l.spent_minor) })) } : { kind: "reminder_failed", error: "unreachable" }, "ready");
  }

  /** Set up, list or stop money reminders. False: these words aren't about reminders. */
  private async reminderWords(run: number, words: string): Promise<boolean> {
    const backend = this.reminders!;
    const language = soundsTwi(words) ? "tw" : "en";
    const wanted = reminderIn(words);
    if (wanted) {
      if (mentionsSecret(wanted.request)) {
        await this.speak(run, { kind: "secret_warning" }, "ready");
        return true;
      }
      await this.enter(run, "processing");
      const made = await backend.create(wanted.request, wanted.schedule, language);
      this.check(run);
      await this.speak(run, made.ok ? { kind: "reminder_set", request: made.reminder.request, schedule: made.reminder.schedule, alertsOn: made.alertsOn } : { kind: "reminder_failed", error: made.error }, "ready");
      return true;
    }
    if (asksForReminders(words)) {
      const list = await backend.list();
      this.check(run);
      await this.speak(run, list ? { kind: "reminder_list", items: list.map((r) => ({ request: r.request, schedule: r.schedule })) } : { kind: "reminder_failed", error: "unreachable" }, "ready");
      return true;
    }
    const stop = stopsReminder(words);
    if (stop !== null) {
      const list = (await backend.list()) ?? [];
      this.check(run);
      const gone: SavedReminder[] = stop === "all" ? list : list[stop - 1] ? [list[stop - 1]!] : [];
      for (const r of gone) await backend.remove(r.id);
      this.check(run);
      await this.speak(run, { kind: "reminder_stopped", count: gone.length }, "ready");
      return true;
    }
    return false;
  }

  /** The person tapped or typed their network: remembered, and the waiting request carries on. */
  chooseNetwork(network: MomoNetwork): Promise<void> {
    if (!this.afterNetwork || !["ready", "success", "failure"].includes(this.state.phase)) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: NETWORK_LABEL[network] }], networkQuestion: false });
      await this.useNetwork(run, network);
    });
  }

  private useNetwork(run: number, network: MomoNetwork): Promise<void> {
    this.momoNetwork?.set(network);
    const then = this.afterNetwork;
    this.afterNetwork = null;
    return then ? then(run, network) : this.speak(run, { kind: "network_set", network }, "ready");
  }

  /**
   * Sending with MTN's menu: the number to type comes from the request, or from a recipient the
   * person saved. Nothing else is guessed (no network from the prefix, no contacts on the web).
   */
  private async ussdSend(run: number, intent: ValidatedIntent): Promise<void> {
    const r = intent.recipient;
    let national: string | null = null;
    if (r?.type === "phone_number") national = r.national;
    else if (r?.type === "contact_name") {
      const words = r.name.trim().toLowerCase();
      const saved = this.recipients.byNickname(r.name) ?? this.recipients.saved().find((s) => s.registeredName.toLowerCase() === words) ?? null;
      national = saved?.national ?? null;
      // "my sister", "my landlord": nobody is saved under that word in a phone book, so ask who,
      // and let the next short answer ("Ama", "024 123 4567") complete this same send.
      // "Send 20 to Mum": the phone book first (people save "Mummy", "Dad"); ask who only if it isn't there.
      if (national === null && isRelation(words) && this.phoneContacts && intent.amountMinor !== null) {
        const found = (await this.searchContacts(words))!;
        this.check(run);
        if (found.matches.length === 1) national = found.matches[0]!.national;
        else if (found.matches.length > 1) return this.pickForUssd(run, r.name, found.matches, { amount: intent.amountMinor, reference: noteFrom(intent.reference) });
      }
      if (national === null && isRelation(words)) {
        this.followUp = { words: withoutRelation(this.lastWords, words), missing: intent.amountMinor === null ? ["amount", "recipient"] : ["recipient"] };
        return this.speak(run, { kind: "who_is", relation: words }, "ready");
      }
      // Not saved here: the phone's own contacts (Android app), searched on the phone.
      if (national === null && this.phoneContacts && intent.amountMinor !== null) {
        const found = (await this.searchContacts(r.name))!;
        this.check(run);
        if (found.status === "no_permission") return this.speak(run, { kind: "contacts_denied", name: r.name }, "ready");
        if (found.status === "ok") {
          const people = uniqueContacts(found.matches);
          if (people.length === 0) return this.speak(run, { kind: "contact_not_found", name: r.name }, "ready");
          if (people.length === 1) national = people[0]!.national;
          else return this.pickForUssd(run, r.name, people, { amount: intent.amountMinor, reference: noteFrom(intent.reference) });
        }
      }
    }
    if (national === null || intent.amountMinor === null) return this.speak(run, { kind: "ussd_need_number" }, "ready");
    // Confirm first: on the phone app the menu is filled in by itself, so a misheard amount or
    // number must be caught here, before anything is dialled.
    return this.confirmUssdSend(run, { amount: intent.amountMinor, national, reference: noteFrom(intent.reference) });
  }

  /** Several contacts match: ask which one. The network is never guessed from the number. */
  private pickForUssd(run: number, words: string, people: PhoneContactMatch[], pending: { amount: Pesewas; reference: string | null }): Promise<void> {
    this.choices.clear();
    this.ussdPick = pending;
    const options: ClarifyOption[] = [];
    people.forEach((person, i) => {
      const phone = normalizeGhanaPhone(person.national);
      if (!phone.ok) return;
      const id = `phone-contact-${i}`;
      this.choices.set(id, { phone: phone.phone, expected: person.name });
      options.push({ contactId: id, name: person.name, masked: maskPhone(phone.phone), network: null });
    });
    return this.speak(run, { kind: "clarify_recipient", name: words, count: options.length }, "clarification", { options });
  }

  private startUssdSend(run: number, handoff: UssdHandoff): Promise<void> {
    this.set({ ussdConfirm: null });
    return this.speak(run, { kind: "ussd", handoff }, "ready", { ussd: handoff });
  }

  /**
   * A payment read from a photo of a receipt, invoice or payment request: shown as what the person
   * asked, then the usual Please-confirm card (nothing is dialled before they say yes).
   */
  payFromPhoto(p: { to: "number"; national: string; amountMinor: number | null; reference: string | null } | { to: "merchant"; merchant: string; amountMinor: number | null; reference: string | null }, said: string): Promise<void> {
    return this.guarded(async (run) => {
      this.set({ ...initialState(this.state.nextOutcome), messages: [...this.state.messages, { from: "user", text: said }] });
      if (p.to === "number") {
        if (p.amountMinor === null) {
          this.followUp = { words: `Send to ${p.national}`, missing: ["amount"] };
          return this.speak(run, { kind: "need_details", missing: ["amount"] }, "ready");
        }
        return this.confirmUssdSend(run, { amount: pesewas(p.amountMinor), national: p.national, reference: p.reference });
      }
      if (p.amountMinor !== null && (await this.overLimit(run, pesewas(p.amountMinor)))) return;
      return this.confirmUssdBill(run, { biller: "MoMo Pay", account: p.merchant, amount: p.amountMinor === null ? null : pesewas(p.amountMinor) });
    });
  }

  /** The Send button on the confirm card. */
  confirmUssd(): Promise<void> {
    const pending = this.state.ussdConfirm;
    if (!pending) return Promise.resolve();
    return this.guarded((run) => this.startUssdSend(run, pending));
  }

  /** The Cancel button on the confirm card. */
  cancelUssd(): Promise<void> {
    if (!this.state.ussdConfirm) return Promise.resolve();
    return this.guarded((run) => this.speak(run, { kind: "ussd_cancelled" }, "ready", { ussdConfirm: null }));
  }

  /** Ask which account to pay from, showing what each one's provider quoted. */
  private async askAccount(run: number, defaultCannot: string | null): Promise<void> {
    if (!this.draft) return;
    const accounts: AccountOption[] = this.routes.map((r) => ({
      accountId: r.accountId,
      name: r.name,
      available: r.available,
      fee: r.fee,
      arrival: r.arrival,
      status: r.status,
      recommended: r.recommended,
    }));
    const best = this.routes.find((r) => r.recommended);
    const cheapest = best && best.fee !== null ? { name: best.name, fee: best.fee } : null;
    await this.speak(run, { kind: "choose_account", amount: this.draft.amount, cheapest, defaultCannot }, "clarification", { accounts });
  }

  /** The user picks the account to pay from (only one that can pay). */
  chooseAccount(accountId: string): Promise<void> {
    const draft = this.draft;
    const account = this.state.accounts.find((a) => a.accountId === accountId);
    if (this.state.phase !== "clarification" || !draft?.payee || draft.sourceAccountId !== null || account?.status !== "ok") return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: account.name }], accounts: [] });
      this.draft = { ...draft, sourceAccountId: accountId, how: "chosen" };
      await this.preparePayee(run, draft.payee!, draft.expected);
    });
  }

  /** From the confirmation card: pay from the cheaper account it suggested instead. The old payment is cancelled first. */
  useCheaperRoute(): Promise<void> {
    const cheaper = this.state.prepared?.cheaper;
    const tx = this.state.transaction;
    const draft = this.draft;
    if (this.state.phase !== "prepared" || !cheaper || !tx || !draft?.payee) return Promise.resolve();
    return this.guarded(async (run) => {
      await this.gateway.cancel(tx);
      this.set({ messages: [...this.state.messages, { from: "user", text: cheaper.name }] });
      this.draft = { ...draft, sourceAccountId: cheaper.accountId, how: "chosen" };
      await this.preparePayee(run, draft.payee!, draft.expected);
    });
  }

  /** With the source account known: find the person (asking which one if several match), then prepare. */
  private async findRecipient(run: number, intent: ValidatedIntent, sourceAccountId: string | null, how: RouteChoice): Promise<void> {
    const recipient = intent.recipient;
    if (recipient === null || intent.amountMinor === null) return this.fail(run, "not_understood", true);
    this.draft = { amount: intent.amountMinor, sourceAccountId, how, payee: null, expected: null, note: noteFrom(intent.reference) };
    this.routes = [];

    if (recipient.type === "phone_number") {
      return this.prepare(run, { e164: recipient.e164, national: recipient.national });
    }
    if (recipient.type === "bank_account") {
      const bank = recipient.bank_code ? bankNamed(recipient.bank_code) : null;
      const number = recipient.account_number ? checkAccountNumber(recipient.account_number) : null;
      if (!bank || !number?.ok) return this.fail(run, "not_understood", true);
      return this.preparePayee(run, { kind: "bank", bankCode: bank.code, accountNumber: number.accountNumber });
    }
    if (recipient.type !== "contact_name") return this.fail(run, "not_understood", true);
    const words = recipient.name;

    // "The person I paid yesterday": recent recipients on this device.
    const recency = recencyOf(words);
    if (recency) {
      const recent = recency.yesterday ? this.recipients.paidYesterday() : this.recipients.recent().slice(0, 1);
      if (recent.length === 0) return this.speak(run, { kind: "no_recent", yesterday: recency.yesterday }, "ready");
      const people = recent.map((r, i) => ({ id: `recent-${i}`, phone: { e164: r.phoneE164, national: r.national }, name: r.registeredName, expected: r.registeredName }));
      return this.pick(run, words, people);
    }

    // A nickname the user gave a saved bank account ("my rent account"): the bank names the holder again.
    const bankNick = this.recipients.bankByNickname(words);
    if (bankNick) return this.preparePayee(run, { kind: "bank", bankCode: bankNick.bankCode, accountNumber: bankNick.accountNumber }, bankNick.registeredName);

    // A nickname the user gave a saved recipient ("Mummy", "my landlord").
    const nicknamed = this.recipients.byNickname(words);
    if (nicknamed) {
      return this.prepare(run, { e164: nicknamed.phoneE164, national: nicknamed.national }, nicknamed.registeredName);
    }

    // Saved recipients by name (always), and phone contacts (if allowed), matched on the device.
    const people: Person[] = matchSavedByName(words, this.recipients.saved()).map((r) => ({
      id: `saved-${r.id}`,
      phone: { e164: r.phoneE164, national: r.national },
      name: r.nickname ? `${r.nickname} (${r.registeredName})` : r.registeredName,
      expected: r.registeredName,
    }));
    if (this.phoneContacts) {
      const found = await this.phoneContacts(words);
      this.check(run);
      if (found.status === "no_permission" && people.length === 0) return this.speak(run, { kind: "contacts_denied", name: words }, "ready");
      uniqueContacts(found.matches).forEach((m, i) => {
        const phone = normalizeGhanaPhone(m.national);
        if (phone.ok && !people.some((p) => p.phone.e164 === phone.phone.e164)) people.push({ id: `phone-contact-${i}`, phone: phone.phone, name: m.name, expected: m.name });
      });
      if (people.length === 0) return this.speak(run, { kind: "contact_not_found", name: words }, "ready");
    } else if (this.contactsAllowed) {
      for (const contact of matchContacts(words)) {
        const phone = normalizeGhanaPhone(contact.phone);
        if (phone.ok && !people.some((p) => p.phone.e164 === phone.phone.e164)) people.push({ id: contact.id, phone: phone.phone, name: contact.name, expected: contact.name });
      }
    }
    if (people.length === 0) {
      return this.contactsAllowed ? this.fail(run, "no_contact", true) : this.speak(run, { kind: "contacts_off", name: words }, "ready");
    }
    await this.pick(run, words, people);
  }

  /** One person: prepare. Several: ask which one, showing each one's current network (REC-05). */
  private async pick(run: number, words: string, people: Person[]): Promise<void> {
    if (people.length === 1) return this.prepare(run, people[0]!.phone, people[0]!.expected);
    this.choices.clear();
    const options: ClarifyOption[] = [];
    for (const person of people) {
      const lookupFrom = this.draft?.sourceAccountId ?? this.lookupAccountId;
      const network = lookupFrom ? await this.gateway.lookupNetwork(lookupFrom, person.phone) : null;
      this.check(run);
      this.choices.set(person.id, { phone: person.phone, expected: person.expected });
      options.push({ contactId: person.id, name: person.name, masked: maskPhone(person.phone), network });
    }
    await this.speak(run, { kind: "clarify_recipient", name: words, count: options.length }, "clarification", { options });
  }

  /** The user picks one of the clarification options. */
  chooseRecipient(contactId: string): Promise<void> {
    if (this.state.phase !== "clarification" || this.state.accounts.length > 0) return Promise.resolve();
    const option = this.state.options.find((o) => o.contactId === contactId);
    const choice = this.choices.get(contactId);
    if (!option || !choice) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: option.name }], options: [] });
      const pick = this.ussdPick;
      this.ussdPick = null;
      if (pick) {
        // Sending through MTN's menu: confirm first, as for a typed number.
        await this.confirmUssdSend(run, { amount: pick.amount, national: choice.phone.national, reference: pick.reference });
        return;
      }
      await this.prepare(run, choice.phone, choice.expected);
    });
  }

  /** After a successful payment: remember the person as recent; offer to save them if they aren't saved. */
  private paid(prepared: Prepared): VoiceState["saveOffer"] {
    const payee = this.draft?.payee;
    // A bank account (REC-07): offered for saving with the holder's name the bank gave.
    if (payee?.kind === "bank") {
      if (this.recipients.isBankSaved(payee.bankCode, payee.accountNumber)) return null;
      return { name: prepared.recipientName, masked: `${bankNamed(payee.bankCode)?.name ?? payee.bankCode} ${maskAccount(payee.accountNumber)}`, saved: false };
    }
    const phone = payee?.kind === "phone" ? payee.phone : null;
    if (!phone) return null;
    this.recipients.recordPayment({ phoneE164: phone.e164, national: phone.national, registeredName: prepared.recipientName, network: prepared.network });
    return this.recipients.isSaved(phone.e164) ? null : { name: prepared.recipientName, masked: maskPhone(phone), saved: false };
  }

  /** "Save recipient" after a successful payment, with an optional nickname ("Mummy"). */
  saveRecipient(nickname?: string): SaveError | null {
    const payee = this.draft?.payee;
    const prepared = this.state.prepared;
    if (payee?.kind === "bank") {
      if (this.state.phase !== "success" || !prepared || !this.state.saveOffer || this.state.saveOffer.saved) return null;
      const saved = this.recipients.saveBank({ bankCode: payee.bankCode, accountNumber: payee.accountNumber, registeredName: prepared.recipientName, nickname: nickname ?? null });
      if (!saved.ok) return saved.error;
      this.set({ saveOffer: { ...this.state.saveOffer, saved: true } });
      return null;
    }
    const phone = payee?.kind === "phone" ? payee.phone : null;
    if (this.state.phase !== "success" || !phone || !prepared || !this.state.saveOffer || this.state.saveOffer.saved) return null;
    const saved = this.recipients.save({ phoneE164: phone.e164, national: phone.national, registeredName: prepared.recipientName, network: prepared.network, nickname: nickname ?? null });
    if (!saved.ok) return saved.error;
    this.set({ saveOffer: { ...this.state.saveOffer, saved: true } });
    return null;
  }

  /** The receipt of the payment that just succeeded (TXN-07). */
  receipt() {
    const tx = this.state.transaction;
    return this.state.phase === "success" && tx ? this.gateway.receipt(tx) : Promise.resolve(null);
  }

  /** Change the amount after preparing: voids the confirmation and re-quotes. */
  changeAmount(amount: Pesewas, spoken: string): Promise<void> {
    if (this.state.phase !== "prepared" || !this.state.transaction || !this.draft?.payee) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: spoken }] });
      await this.requote(run, amount);
    });
  }

  /**
   * While the confirmation card is showing: "make it 150 cedis" (typed or
   * spoken). Only the amount can change here; the amount is read on the
   * device (it is just a number), re-quoted, and must be confirmed again.
   */
  correct(text: string): Promise<void> {
    const words = text.trim();
    if (words === "" || this.state.phase !== "prepared" || !this.state.transaction || !this.draft?.payee) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: words }] });
      await this.applyCorrection(run, words);
    }).then(() => this.answerAfter(Promise.resolve()));
  }

  private async applyCorrection(run: number, words: string): Promise<void> {
    if (mentionsSecret(words)) return this.speak(run, { kind: "secret_warning" }, "prepared");
    const answer = yesOrNo(words);
    if (answer) {
      this.answer = answer;
      return this.enter(run, "prepared");
    }
    const amount = amountIn(words);
    if (amount === null) return this.speak(run, { kind: "correction_unclear" }, "prepared");
    if (amount === this.draft?.amount) return this.speak(run, { kind: "same_amount" }, "prepared");
    await this.requote(run, amount);
  }

  /** New amount: voids the confirmation and gets a fresh fee quote. */
  private async requote(run: number, amount: Pesewas): Promise<void> {
    const tx = this.state.transaction;
    const payee = this.draft?.payee;
    if (!tx || !payee || !this.draft) return;
    this.draft = { ...this.draft, amount };
    await this.enter(run, "processing");
    const quote = await this.gateway.changeAmount(tx, amount, payee);
    this.check(run);
    await this.quoted(run, quote, true);
  }

  /** "Confirm and authorise": hand off to the provider. The microphone turns off. */
  /** riskAcknowledged: the user ticked "I've checked" on the scam warning (needed for a high one). */
  confirm(riskAcknowledged = false): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "prepared" || !tx) return Promise.resolve();
    const risk = this.state.prepared?.risk;
    if (risk?.level === "high" && !risk.acknowledged && !riskAcknowledged) return Promise.resolve();
    // PRD SEC-AUTH-001: no recording during authentication.
    this.speech?.stop();
    return this.guarded(async (run) => {
      const auth = await this.gateway.confirmAndAuthorise(tx, riskAcknowledged);
      this.check(run);
      if (!auth.ok) return this.fail(run, auth.reason, true, auth.transaction);
      const providerName = this.source?.provider ?? "";
      await this.enter(run, "authentication", {
        transaction: auth.transaction,
        changed: false,
        authorisation: { providerName, instructions: auth.instructions, simulated: auth.simulatedPrompt, waiting: false },
        messages: [...this.state.messages, { from: "assistant", message: { kind: "auth_started", providerName } }],
      });
    });
  }

  /**
   * The user approved on the provider's prompt. Simulated providers: the demo stand-in answers
   * the prompt first. Real providers: ask the provider; if it isn't approved yet, keep waiting.
   */
  approve(): Promise<void> {
    const tx = this.state.transaction;
    const auth = this.state.authorisation;
    if (this.state.phase !== "authentication" || !tx) return Promise.resolve();
    const real = auth?.simulated === false;
    return this.guarded(async (run) => {
      if (!real) {
        await this.gateway.approveOnProvider(tx);
        this.set({ authorisation: null });
        await this.enter(run, "processing");
        await this.gateway.setNextOutcome(tx, this.state.nextOutcome);
      }
      const submitted = await this.gateway.submit(tx);
      this.check(run);
      if (real) {
        if (!submitted.ok && submitted.reason === "authorisation_not_approved") {
          this.set({ authorisation: { ...auth, waiting: true } });
          return;
        }
        this.set({ authorisation: null });
        await this.enter(run, "processing");
      }
      if (!submitted.ok) return this.fail(run, submitted.reason, true, submitted.transaction);
      const current = submitted.transaction;
      const status = submitted.status;
      if (status === "declined") return this.fail(run, "declined", true, current);
      const providerReference = current.providerReference;
      if (providerReference) this.record(providerReference, status, "submit_response");
      await this.wait(run, 900);

      const prepared = this.state.prepared;
      const result: Result = {
        status: status === "processing" ? "pending" : status,
        providerReference,
        reason: status === "failed" ? "failed" : null,
        retryAllowed: isSafeToRetry(current),
      };
      if (status === "successful" && prepared) {
        return this.speak(run, { kind: "success", amount: prepared.amount, total: prepared.total, recipientName: prepared.recipientName }, "success", {
          transaction: current,
          result,
          saveOffer: this.paid(prepared),
        });
      }
      const message: AssistantMessage = status === "failed" ? { kind: "failed", reason: "failed" } : { kind: "delayed" };
      await this.speak(run, message, "failure", { transaction: current, result });
    });
  }

  /** Demo stand-in for the user declining (or a wrong PIN) on the provider's prompt. */
  decline(): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "authentication" || !tx) return Promise.resolve();
    return this.guarded(async (run) => {
      await this.gateway.declineOnProvider(tx);
      this.set({ authorisation: null });
      const submitted = await this.gateway.submit(tx);
      this.check(run);
      await this.fail(run, "declined", true, submitted.transaction ?? tx);
    });
  }

  /**
   * Ask the provider for the current status (PRD §35: query before any retry).
   * The response is recorded as evidence. A final answer resolves the
   * transaction, or resolves the dispute if one was opened.
   */
  checkStatus(): Promise<void> {
    const tx = this.state.transaction;
    const reference = tx?.providerReference;
    if (this.state.phase !== "failure" || !tx || !reference) return Promise.resolve();
    // Still with the provider (the server's in-flight states), or disputed.
    if (!["submitted", "processing", "pending", "unknown", "disputed"].includes(tx.status)) return Promise.resolve();
    return this.guarded(async (run) => {
      await this.enter(run, "processing");
      const response = await this.gateway.status(tx);
      this.check(run);
      if (!response.ok) return this.speak(run, { kind: "still_pending" }, "failure");
      const status = response.status;
      this.record(reference, status, "status_query");

      let current = response.transaction;
      if (tx.status === "disputed") {
        // The dispute is tracked here; a final answer from the provider resolves it.
        const resolved = status === "successful" || status === "failed" ? transition(tx, { type: "dispute_resolved", outcome: status }) : null;
        current = resolved?.ok ? resolved.transaction : tx;
      }

      const result: Result = {
        status: current.status === "successful" ? "successful" : current.status === "failed" ? "failed" : status === "unknown" ? "unknown" : "pending",
        providerReference: reference,
        // It was pending or unknown, so the money had left: a failure now means a refund.
        reason: current.status === "failed" ? "refunded" : null,
        retryAllowed: isSafeToRetry(current),
      };
      const prepared = this.state.prepared;
      if (current.status === "successful" && prepared) {
        return this.speak(run, { kind: "success", amount: prepared.amount, total: prepared.total, recipientName: prepared.recipientName }, "success", {
          transaction: current,
          result,
          saveOffer: this.paid(prepared),
        });
      }
      const message: AssistantMessage = current.status === "failed" ? { kind: "failed", reason: "refunded" } : { kind: "still_pending" };
      await this.speak(run, message, "failure", { transaction: current, result });
    });
  }

  /** Build the dispute evidence package for the current transaction. */
  buildDossier(now: Date = new Date()): DossierResult | null {
    const tx = this.state.transaction;
    const prepared = this.state.prepared;
    if (!tx || !prepared) return null;
    const sourceId = tx.details.sourceAccountId;
    return buildDisputeDossier({
      transaction: tx,
      source: {
        institutionCode: `DEMO-${sourceId.split("-main")[0]?.toUpperCase() ?? "SRC"}`,
        institutionName: this.source?.provider ?? sourceId,
        identifier: this.source?.identifier ?? "",
      },
      destination: {
        institutionCode: `DEMO-${prepared.network.toUpperCase()}`,
        institutionName: prepared.network,
        identifier: tx.details.recipientId,
      },
      callbacks: this.state.callbacks,
      dossierId: `DEMO-DOSSIER-${tx.id}`,
      now,
    });
  }

  /** Submit the dispute (simulated support API). Retry stays locked. */
  submitDispute(): void {
    const tx = this.state.transaction;
    if (this.state.phase !== "failure" || !tx || this.state.dispute) return;
    const opened = transition(tx, { type: "open_dispute" });
    if (!opened.ok) return;
    this.set({ transaction: opened.transaction });
    const dossier = this.buildDossier();
    if (!dossier?.ok) return;
    const caseId = `DEMO-CASE-${tx.id.replace("VOICE-TX-", "")}`;
    this.set({
      dispute: { caseId, dossier: dossier.dossier },
      result: this.state.result ? { ...this.state.result, retryAllowed: false } : null,
      messages: [...this.state.messages, { from: "assistant", message: { kind: "dispute_submitted", caseId } }],
    });
  }

  /** Prototype only: the provider finally settles a pending/unknown transaction. */
  simulateSettlement(outcome: "successful" | "failed"): Promise<void> {
    const tx = this.state.transaction;
    return tx?.providerReference ? this.gateway.settle(tx, outcome) : Promise.resolve();
  }

  /** Cancel before submission. Nothing is sent. */
  cancel(): void {
    const phase = this.state.phase;
    if (phase === "listening" && this.correcting) {
      // Stop listening for a new amount; the payment and its card stay as they were.
      this.speech?.stop();
      this.run += 1;
      this.correcting = false;
      this.set({ phase: "prepared", transcript: "" });
      return;
    }
    if (this.pendingNote && phase === "ready") {
      // Stop at the reference question: nothing was asked of the provider yet.
      this.pendingNote = null;
      this.draft = null;
      this.run += 1;
      this.set({ ...initialState(this.state.nextOutcome), messages: [...this.state.messages, { from: "assistant", message: { kind: "cancelled" } }] });
      return;
    }
    if (!["listening", "processing", "speaking", "clarification", "prepared", "authentication"].includes(phase)) return;
    const tx = this.state.transaction;
    // Once submitted, the lifecycle refuses to cancel: only before submission.
    const cancelled = tx ? transition(tx, { type: "cancel" }) : null;
    if (cancelled && !cancelled.ok) return;
    if (tx) void this.gateway.cancel(tx).catch(() => {});
    this.speech?.stop();
    this.routes = [];
    this.run += 1; // stop any running step
    this.set({
      ...initialState(this.state.nextOutcome),
      transaction: cancelled?.ok ? cancelled.transaction : null,
      messages: [...this.state.messages, { from: "assistant", message: { kind: "cancelled" } }],
    });
  }

  /**
   * FRAUD-001: "Report a scam" from the confirmation card. The payment is stopped
   * (it hasn't been sent) and the report kept for review. Nothing is said to the other person.
   */
  reportScam(reason: ScamReportReason = "scam_warning"): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "prepared" || !tx) return Promise.resolve();
    this.speech?.stop();
    return this.guarded(async (run) => {
      const r = await this.gateway.reportScam(tx, reason);
      this.check(run);
      this.routes = [];
      await this.speak(run, { kind: "scam_reported", stopped: r.stopped }, "ready", { transaction: r.transaction, prepared: null, changed: false });
    });
  }

  /** Prototype only: show the listening state with a finished transcript. */
  previewListening(): void {
    // Drop the finished user message so the transcript is not shown twice.
    this.set({ phase: "listening", messages: this.state.messages.filter((m) => m.from !== "user") });
  }

  /** Start a new conversation. */
  /** "Skip" on the reference question: carry on with no reference. */
  skipNote(): Promise<void> {
    if (!this.pendingNote || this.state.phase !== "ready") return Promise.resolve();
    return this.guarded((run) => this.answerNote(run, null));
  }

  /** words: the reference, said or typed; null: skipped. */
  private async answerNote(run: number, words: string | null): Promise<void> {
    const pending = this.pendingNote;
    if (!pending || !this.draft) return;
    this.set({ noteQuestion: false });
    if (words !== null && mentionsSecret(words)) return this.speak(run, { kind: "secret_warning" }, "ready", { noteQuestion: true });
    const skipped = words === null || yesOrNo(words) === "no" || /^(?:skip|none|nothing|no reference|no need)[.!]?$/i.test(words.trim());
    const note = skipped ? null : noteFrom(words!.trim().replace(/^(?:the\s+)?(?:reference|ref|it's|it is|for)\s*(?:is|should say|:|-)?\s*/i, ""));
    if (!skipped && !note) return this.speak(run, { kind: "reference_unclear" }, "ready", { noteQuestion: true });
    this.pendingNote = null;
    this.draft = { ...this.draft, note };
    await this.preparePayee(run, pending.payee, pending.expected);
  }

  reset(): void {
    this.pendingNote = null;
    this.speech?.stop();
    this.run += 1;
    this.draft = null;
    this.routes = [];
    this.queued = [];
    this.set(initialState(this.state.nextOutcome));
  }

  // ---- steps --------------------------------------------------------------------

  /** expected: the name the user had for this person, checked against the provider's registered name. */
  private prepare(run: number, phone: GhanaPhone, expected: string | null = null): Promise<void> {
    return this.preparePayee(run, phonePayee(phone), expected);
  }

  private async preparePayee(run: number, payee: Payee, expected: string | null = null): Promise<void> {
    if (!this.draft) return;
    this.draft = { ...this.draft, payee, expected };
    await this.enter(run, "processing");
    const { how, amount } = this.draft;
    // Compare routes unless the user named the account (then it's their choice, as said).
    if (how !== "named" && this.routes.length === 0) {
      this.routes = await this.gateway.routes(payee, amount, this.defaultAccountId);
      this.check(run);
    }
    if (this.draft.sourceAccountId === null && how === "cheapest") {
      const best = this.routes.find((r) => r.recommended);
      // None can pay: show them all, with why.
      if (best) this.draft = { ...this.draft, sourceAccountId: best.accountId };
      else this.draft = { ...this.draft, how: "chosen" };
    }
    // Only one account, and it can pay this: there's nothing to choose, so don't ask.
    if (this.draft.sourceAccountId === null && this.routes.length === 1 && this.routes[0]!.status === "ok") {
      this.draft = { ...this.draft, sourceAccountId: this.routes[0]!.accountId, how: "chosen" };
    }
    const source = this.draft.sourceAccountId;
    if (source === null) {
      if (this.routes.length === 0) return this.fail(run, "provider_unavailable", true);
      return this.askAccount(run, null);
    }
    if (how === "default") {
      const own = this.routes.find((r) => r.accountId === source);
      // The default can't pay this: say so and offer the others, rather than failing.
      if (own && own.status !== "ok" && this.routes.some((r) => r.status === "ok")) {
        this.draft = { ...this.draft, sourceAccountId: null, how: "chosen" };
        return this.askAccount(run, own.name);
      }
    }
    // One optional question, before anything is asked of the provider: what should the reference say?
    if (this.askReference && payee.kind === "phone" && !this.draft.note && !this.draft.noteAsked) {
      this.draft = { ...this.draft, noteAsked: true };
      this.pendingNote = { payee, expected: this.draft.expected };
      return this.speak(run, { kind: "ask_reference" }, "ready", { noteQuestion: true });
    }
    this.source = await this.gateway.accountInfo(source);
    // FRAUD-001: only a pattern code leaves the device, never the words.
    const riskHints = { scam: scamPatternIn(this.lastWords), nameMismatch: false };
    const note = this.draft?.note ?? null;
    const quote = await this.gateway.prepare({ sourceAccountId: source, payee, amount, riskHints, ...(note ? { note } : {}) });
    this.check(run);
    await this.quoted(run, quote, false);
  }

  /** What the card says about the account used, and a cheaper one if there is (ROUTE-001). */
  private routeNotes(fee: Pesewas): Pick<Prepared, "route" | "cheaper"> {
    const source = this.draft?.sourceAccountId ?? "";
    const how = this.draft?.how ?? "named";
    const own = this.routes.find((r) => r.accountId === source);
    const usable = this.routes.filter((r) => r.status === "ok").length;
    const route = { how, cheapest: own?.recommended === true && usable > 1, usable, arrival: own?.arrival ?? null };
    // Compare with the fee actually quoted now, not the earlier estimate.
    const better = how === "named" ? null : cheaperRoute(this.routes.map((r) => (r.accountId === source ? { ...r, fee } : r)), source);
    const cheaper = better
      ? { accountId: better.route.accountId, name: better.route.name, fee: better.route.fee!, saving: better.saving, arrival: better.route.arrival }
      : null;
    return { route, cheaper };
  }

  /** After verifying the recipient and quoting the fee: ask for confirmation. */
  private async quoted(run: number, quote: GatewayResult<Quote>, changed: boolean): Promise<void> {
    if (!quote.ok) return this.fail(run, quote.reason, true, quote.transaction);
    await this.wait(run, 500);
    const prepared: Prepared = {
      amount: quote.amount,
      fee: quote.fee,
      total: quote.total,
      recipientName: quote.recipientName,
      recipientMasked: quote.recipientMasked,
      network: quote.network,
      sourceName: this.source?.account ?? "",
      expectedName: this.draft?.expected && !namesAgree(this.draft.expected, quote.recipientName) ? this.draft.expected : null,
      ...(quote.bank ? { bank: true as const } : {}),
      risk: quote.risk,
      ...this.routeNotes(quote.fee),
      ...(quote.note ? { note: quote.note } : {}),
    };
    const message: AssistantMessage = changed
      ? { kind: "details_changed" }
      : prepared.risk?.level === "high" && !prepared.risk.acknowledged
        ? { kind: "risk_warning", signals: prepared.risk.signals.map((sig) => sig.code) }
      : prepared.expectedName
        ? { kind: "name_mismatch", expected: prepared.expectedName, registered: prepared.recipientName, amount: prepared.amount, fee: prepared.fee }
        : {
            kind: "confirm_summary",
            amount: prepared.amount,
            fee: prepared.fee,
            recipientName: prepared.recipientName,
            network: prepared.network,
            ...(prepared.route.how === "cheapest" ? { cheapestFrom: prepared.sourceName } : {}),
          };
    await this.speak(run, message, "prepared", { transaction: quote.transaction, prepared, changed });
  }

  private async fail(run: number, reason: FailureReason, retryAllowed: boolean, tx?: Transaction): Promise<void> {
    const paused = reason === "sending_paused";
    await this.speak(run, { kind: "failed", reason }, "failure", {
      transaction: tx ?? this.state.transaction,
      authorisation: null,
      // Trying again won't help while sending is paused: the Safety screen says why and until when.
      result: { status: "failed", providerReference: tx?.providerReference ?? null, reason, retryAllowed: retryAllowed && !paused },
      ...(paused ? { safetyHandoff: { report: false } } : {}),
    });
  }

  /** Show the assistant speaking for a moment, then move to the next phase. */
  private async speak(run: number, message: AssistantMessage, then: Phase, patch: Partial<VoiceState> = {}): Promise<void> {
    // A payment started in a network's or bank's menu goes into Activity (not balances or browsing).
    if (message.kind === "ussd" && this.menuActivity && !this.records.has(message.handoff)) this.records.set(message.handoff, this.menuActivity.start(message.handoff));
    const n = this.state.messages.filter((m) => m.from === "assistant" && m.message.kind === message.kind).length;
    await this.enter(run, "speaking", {
      ...patch,
      messages: [...this.state.messages, { from: "assistant", message, ...(n > 0 ? { n } : {}), ...(this.repliesInTwi() ? { lang: "tw" as const } : {}) }],
    });
    await this.pause(run, 1200);
    await this.enter(run, then);
  }

  /** The short pause after a reply; `hurry()` (the person interrupts) ends it at once. */
  private hurried: (() => void) | null = null;
  private async pause(run: number, ms: number): Promise<void> {
    await Promise.race([this.delay(ms), new Promise<void>((done) => (this.hurried = done))]);
    this.hurried = null;
    this.check(run);
  }
  private async hurry(): Promise<void> {
    this.hurried?.();
    // The reply's next phase is set right after the pause ends.
    for (let i = 0; i < 20 && this.state.phase === "speaking"; i++) await new Promise((r) => setTimeout(r, 5));
  }

  // ---- helpers --------------------------------------------------------------------

  /** Twi replies for Twi, and for Twi mixed with English ("Mepɛ sɛ me send 20 cedis kɔma Ama"). */
  private repliesInTwi(): boolean {
    // Twi words in what was just said (ɛ/ɔ or common Twi words) answer in Twi, on every path.
    return this.state.language === "tw" || soundsTwi(this.lastWords);
  }

  private record(providerReference: string, status: string, channel: ProviderCallback["channel"]): void {
    this.set({
      callbacks: [...this.state.callbacks, { receivedAt: new Date().toISOString(), providerReference, status, channel }],
    });
  }

  private async guarded(work: (run: number) => Promise<void>): Promise<void> {
    this.run += 1;
    const run = this.run;
    try {
      await work(run);
    } catch (error) {
      if (error instanceof Halt || error instanceof Aborted) return;
      // e.g. the API server is not running: say so instead of hanging.
      console.error("Voice session step failed:", error);
      // fetch() throws TypeError when the server can't be reached at all: say that, not "provider".
      const reason: FailureReason = error instanceof TypeError ? "server_unreachable" : "provider_unavailable";
      if (run === this.run) await this.fail(run, reason, true).catch(() => {});
    }
  }

  private check(run: number): void {
    if (run !== this.run) throw new Aborted();
  }

  private async wait(run: number, ms: number): Promise<void> {
    await this.delay(ms);
    this.check(run);
  }

  private async enter(run: number, phase: Phase, patch: Partial<VoiceState> = {}): Promise<void> {
    this.check(run);
    this.set({ ...patch, phase });
    if (this.stopAt === phase) {
      this.stopAt = undefined;
      throw new Halt();
    }
  }
}

/** Build a session already at a given phase (prototype "jump to state"). */
export async function sessionAt(phase: Phase, outcome: MockOutcome = "successful", gateway?: PaymentGateway, assistant?: TextAssistant): Promise<VoiceSession> {
  const instant = { delay: async () => {}, ...(gateway ? { gateway } : {}), ...(assistant ? { assistant } : {}) };
  if (phase === "listening" || phase === "processing" || phase === "speaking") {
    // Stop the scripted run the moment it reaches this phase. For "listening"
    // we stop at processing so the whole transcript is visible.
    const session = new VoiceSession({ ...instant, stopAt: phase === "listening" ? "processing" : phase });
    await session.start("send-ama");
    if (phase === "listening") session.previewListening();
    return session;
  }
  const session = new VoiceSession(instant);
  session.setNextOutcome(outcome);
  if (phase === "ready") return session;
  await session.start("send-ama");
  if (phase === "clarification") return session;
  await session.chooseRecipient("c1");
  await session.chooseAccount(DEFAULT_SOURCE_ACCOUNT);
  if (phase === "prepared") return session;
  await session.confirm();
  if (phase === "authentication") return session;
  if (phase === "failure") session.setNextOutcome(outcome === "successful" ? "failed" : outcome);
  await session.approve();
  return session;
}

/** A short "yes" or "no" on its own (English or Twi), or null. Anything longer is not an answer. */
export function yesOrNo(text: string): "yes" | "no" | null {
  const t = text.trim().toLowerCase().replace(/[.!?,]+$/g, "").replace(/^(?:please|ok(?:ay)?,?)\s+/, "");
  if (/^(?:yes|yeah|yep|yes please|confirm|send(?: it)?|go ahead|do it|aane|aan|yoo|yɔ|yiw)$/.test(t)) return "yes";
  if (/^(?:no|nope|no thanks|don'?t(?: send(?: it)?)?|stop|cancel|daabi|dabi|gyae)$/.test(t)) return "no";
  return null;
}

/** A payment reference worth sending: plain words, at most 40 characters, never a PIN or a code. */
export function noteFrom(reference: string | null): string | null {
  const words = reference?.trim().replace(/\s+/g, " ") ?? "";
  if (words === "" || words.length > 40 || /\d{4,}/.test(words) || mentionsSecret(words)) return null;
  return /^[\p{L}\p{N} .,'&()-]+$/u.test(words) ? words : null;
}

/**
 * How much of a send is still missing from an answer: 0 or more for one money transfer,
 * 3 for "didn't understand" (anything beats it), -1 for some other clear request
 * (left alone), and -1 for several requests at once.
 */
export function gapsIn(answer: TextAnswer): number {
  if (!answer.ok || (answer.drafts && answer.drafts.length > 1)) return -1;
  const raw = draftToRaw(answer.draft);
  const intent = typeof raw === "object" && raw !== null ? (raw as { intent?: unknown }).intent : undefined;
  if (intent === "help_request") return 3;
  if (intent !== "money_transfer") return -1;
  const validated = validateIntent(raw, { accountIds: ACCOUNT_IDS });
  if (!validated.ok) return 3;
  return (validated.intent.amountMinor === null ? 1 : 0) + (validated.intent.recipient === null ? 1 : 0);
}

/** The earlier request and the short answer to "how much, and to whom?" as one sentence. */
export function joinFollowUp(followUp: { words: string; missing: ReadonlyArray<"amount" | "recipient"> }, answer: string): string {
  const said = answer.trim().replace(/[.!?]+$/, "");
  if (followUp.missing.length === 2) return `send ${said}`;
  if (followUp.missing[0] === "recipient") return `${followUp.words} to ${said.replace(/^to\s+/i, "")}`;
  return `${followUp.words} ${said}`;
}

const NETWORK_LABEL: Record<MomoNetwork, string> = { mtn: "MTN", telecel: "Telecel", at: "AT" };

const RELATIONS = new Set([
  "sister", "sis", "sista", "brother", "bro", "mum", "mom", "mummy", "mommy", "mother", "mama", "maame", "dad", "daddy", "father", "papa", "dada",
  "wife", "husband", "son", "daughter", "auntie", "aunty", "aunt", "uncle", "cousin", "nephew", "niece", "grandma", "grandmother", "grandpa", "grandfather", "nana",
  "landlord", "landlady", "friend", "boss", "pastor", "girlfriend", "boyfriend", "babe", "baby", "fiancee", "fiance", "nuabaa", "nuabarima", "wofa", "sewaa",
]);

/** How people save family in their phone book: "mum" is also searched as "Mummy", "Mother", "Maame"… */
const RELATION_NAMES: string[][] = [
  ["mum", "mom", "mummy", "mommy", "mother", "mama", "maame"],
  ["dad", "daddy", "father", "papa", "dada"],
  ["sister", "sis", "sista"],
  ["brother", "bro"],
  ["wife", "husband", "babe", "baby"],
  ["auntie", "aunty", "aunt"],
  ["grandma", "grandmother", "nana"],
  ["grandpa", "grandfather"],
];

/** A word for who someone is to you ("sister", "landlord"), not their name. */
export function isRelation(words: string): boolean {
  return RELATIONS.has(words.trim().toLowerCase().replace(/^(?:my|me|wo)\s+/, "").replace(/'s$/, ""));
}

/** The request without "(to) my sister", so the answer to "who's your sister?" can take its place. */
export function withoutRelation(text: string, relation: string): string {
  const r = relation.trim().toLowerCase().replace(/^(?:my|me|wo)\s+/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text
    .replace(new RegExp(`\\b(?:to\\s+|for\\s+)?(?:my|me|wo)\\s+${r}\\b`, "i"), " ")
    .replace(new RegExp(`\\b${r}\\b`, "i"), " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ghana mobile numbers only, one entry per name and number, at most 10. */
export function uniqueContacts(matches: readonly PhoneContactMatch[]): PhoneContactMatch[] {
  const seen = new Set<string>();
  const out: PhoneContactMatch[] = [];
  for (const m of matches) {
    const phone = normalizeGhanaPhone(m.national);
    if (!phone.ok || !m.name.trim()) continue;
    const key = `${m.name.trim().toLowerCase()}|${phone.phone.national}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: m.name.trim(), national: phone.phone.national });
    if (out.length === 10) break;
  }
  return out;
}

/** Billers as printed on their bills ("ecg" → "ECG"); anything else just starts with a capital. */
const BILLER_NAMES: Record<string, string> = { ecg: "ECG", nedco: "NEDCo", water: "Ghana Water", gwcl: "Ghana Water", "ghana water": "Ghana Water", dstv: "DStv", gotv: "GOtv", startimes: "StarTimes", surfline: "Surfline", nhis: "NHIS" };
export function billerLabel(name: string): string {
  const key = name.trim().toLowerCase();
  return BILLER_NAMES[key] ?? key.replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Is what the microphone heard just the app's own voice (said while the reply was playing)? True
 * when nearly all its words are in the reply. A real interruption ("stop", "no, 50") is not.
 */
export function isEcho(heard: string, saying: string): boolean {
  const words = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const said = new Set(words(saying));
  const got = words(heard);
  if (got.length === 0) return true;
  if (got.length === 1) return said.has(got[0]!) && !STOP_WORDS.has(got[0]!);
  return got.filter((w) => said.has(w)).length / got.length >= 0.75;
}
const STOP_WORDS = new Set(["stop", "no", "yes", "cancel", "wait", "dabi", "aane", "gyae"]);

/** Words that start a request of their own (not an answer to "say yes or no"). */
export function isNewRequest(words: string): boolean {
  const w = words.trim();
  return (
    /^(?:please\s+)?(?:buy|send|pay|check|show|call|phone|ring|save|remind|set|remove|delete|cancel\s+my|my|how|what|who|when|where|open|transfer|top\s*up|tɔ|fa|frɛ|kyerɛ|hwɛ|tua|kae)(?=\s|$|[.,!?])/i.test(w) ||
    callIn(w) !== null ||
    goalIn(w) !== null ||
    limitIn(w) !== null
  );
}
