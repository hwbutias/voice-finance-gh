/**
 * The voice assistant's conversation logic, without any UI.
 *
 * Each step goes through the tested core:
 *   validateIntent()  checks what the (scripted) AI proposed
 *   matchContacts()   finds "Ama" on the device
 *   MockProvider      verifies the registered name, quotes the fee, authorises, submits
 *   transition()      enforces the transaction lifecycle rules
 *
 * The UI subscribes to state changes and calls the actions (start, choose,
 * confirm, approve...). Actions that are not allowed in the current phase are
 * ignored, e.g. the microphone cannot start during authentication.
 */

import { buildDisputeDossier, type DisputeDossier, type DossierResult, type ProviderCallback } from "../../../src/dispute.js";
import { validateIntent } from "../../../src/intent.js";
import {
  createTransaction,
  isSafeToRetry,
  transition,
  type Transaction,
  type TransactionEvent,
} from "../../../src/lifecycle.js";
import type { Pesewas } from "../../../src/money.js";
import { maskPhone, normalizeGhanaPhone, type GhanaPhone } from "../../../src/phone.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { MockProvider, type MockOutcome } from "../../../src/provider/mock.js";
import type { ProviderError } from "../../../src/provider/types.js";
import { matchContacts } from "./contacts";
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
  | "declined"
  | "failed"
  /** Failed after the money had left (pending/unknown): the provider returned it. */
  | "refunded"
  | "not_understood"
  | "no_contact"
  | ProviderError;

/** What the assistant says. The UI turns these into English or Twi text. */
export type AssistantMessage =
  | { kind: "clarify_recipient"; name: string; count: number }
  | { kind: "confirm_summary"; amount: Pesewas; fee: Pesewas; recipientName: string; network: string }
  | { kind: "details_changed" }
  | { kind: "auth_started"; providerName: string }
  | { kind: "success"; total: Pesewas; recipientName: string }
  | { kind: "failed"; reason: FailureReason }
  | { kind: "delayed" }
  | { kind: "still_pending" }
  | { kind: "dispute_submitted"; caseId: string }
  | { kind: "cancelled" };

export type Message = { from: "user"; text: string } | { from: "assistant"; message: AssistantMessage };

export type ClarifyOption = { contactId: string; name: string; masked: string; network: string | null };

export type Prepared = {
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  recipientName: string;
  recipientMasked: string;
  network: string;
  sourceName: string;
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
  prepared: Prepared | null;
  /** True when details changed after preparing, so the user must confirm afresh. */
  changed: boolean;
  authorisation: { providerName: string; instructions: string } | null;
  result: Result | null;
  nextOutcome: MockOutcome;
  transaction: Transaction | null;
  /** Every provider response about the submitted transaction: dispute evidence. */
  callbacks: ProviderCallback[];
  dispute: { caseId: string; dossier: DisputeDossier } | null;
};

export type SessionOptions = {
  /** Pause between animation steps. Tests pass a no-op. */
  delay?: (ms: number) => Promise<void>;
  /** Stop when this phase is reached (used to jump to a state in the prototype). */
  stopAt?: Phase;
};

/** Default source account (PRD ACC-04): Telecel Cash, as in the spec's confirm card. */
export const DEFAULT_SOURCE_ACCOUNT = "telecel-cash-main";

const ACCOUNT_IDS = DEMO_PROVIDERS.flatMap((p) => p.accounts.map((a) => a.id));

/** The demo user's own wallet numbers (fictional), used for the dossier's masked source. */
const OWN_ACCOUNT_NUMBERS: Record<string, string> = {
  "telecel-cash-main": "020 765 4321",
  "mtn-momo-main": "024 765 4321",
  "at-money-main": "026 765 4321",
  "gcb-savings": "1021304050607",
};

class Halt extends Error {}
class Aborted extends Error {}

const initialState = (nextOutcome: MockOutcome = "successful"): VoiceState => ({
  phase: "ready",
  transcript: "",
  language: null,
  messages: [],
  options: [],
  prepared: null,
  changed: false,
  authorisation: null,
  result: null,
  nextOutcome,
  transaction: null,
  callbacks: [],
  dispute: null,
});

export class VoiceSession {
  private state: VoiceState = initialState();
  private readonly listeners = new Set<() => void>();
  private readonly delay: (ms: number) => Promise<void>;
  /** Cleared once reached, so later actions run normally. */
  private stopAt: Phase | undefined;
  private readonly providers = new Map<string, MockProvider>();
  private readonly accountProvider = new Map<string, { provider: MockProvider; name: string; displayName: string }>();
  /** Increases on every new run; older async work sees the change and stops. */
  private run = 0;
  private txCounter = 0;
  private draft: { amount: Pesewas; sourceAccountId: string; phone: GhanaPhone | null } | null = null;
  private quoteId: string | null = null;
  private authorisationId: string | null = null;

  constructor(options: SessionOptions = {}) {
    this.delay = options.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.stopAt = options.stopAt;
    for (const config of DEMO_PROVIDERS) {
      const provider = new MockProvider(config);
      this.providers.set(config.providerId, provider);
      for (const account of config.accounts) {
        this.accountProvider.set(account.id, { provider, name: config.providerName, displayName: account.displayName });
      }
    }
  }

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
      const recipient = intent.recipient;
      if (recipient === null || intent.amountMinor === null) return this.fail(run, "not_understood", true);
      this.draft = {
        amount: intent.amountMinor,
        sourceAccountId: intent.sourceAccountId ?? DEFAULT_SOURCE_ACCOUNT,
        phone: null,
      };

      if (recipient.type === "phone_number") {
        return this.prepare(run, { e164: recipient.e164, national: recipient.national });
      }
      if (recipient.type !== "contact_name") return this.fail(run, "not_understood", true);

      const matches = matchContacts(recipient.name);
      if (matches.length === 0) return this.fail(run, "no_contact", true);
      if (matches.length === 1) {
        const phone = normalizeGhanaPhone(matches[0]?.phone ?? "");
        return phone.ok ? this.prepare(run, phone.phone) : this.fail(run, "not_understood", true);
      }

      // Several matches: ask which one, showing each person's current network.
      const source = this.source();
      const options: ClarifyOption[] = [];
      for (const contact of matches) {
        const phone = normalizeGhanaPhone(contact.phone);
        if (!phone.ok) continue;
        const lookup = await source.provider.verifyRecipient({ phoneE164: phone.phone.e164 });
        options.push({
          contactId: contact.id,
          name: contact.name,
          masked: maskPhone(phone.phone),
          network: lookup.ok ? lookup.value.network : null,
        });
      }
      await this.speak(run, { kind: "clarify_recipient", name: recipient.name, count: options.length }, "clarification", { options });
    });
  }

  /** The user picks one of the clarification options. */
  chooseRecipient(contactId: string): Promise<void> {
    if (this.state.phase !== "clarification") return Promise.resolve();
    const option = this.state.options.find((o) => o.contactId === contactId);
    const contact = matchContacts(option?.name ?? "")[0];
    const phone = normalizeGhanaPhone(contact?.phone ?? "");
    if (!option || !phone.ok) return Promise.resolve();
    return this.guarded(async (run) => {
      this.set({ messages: [...this.state.messages, { from: "user", text: option.name }], options: [] });
      await this.prepare(run, phone.phone);
    });
  }

  /** Change the amount after preparing: voids the confirmation and re-quotes. */
  changeAmount(amount: Pesewas, spoken: string): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "prepared" || !tx || !this.draft?.phone) return Promise.resolve();
    const phone = this.draft.phone;
    return this.guarded(async (run) => {
      const changed = this.apply(tx, { type: "change_details", changes: { amount } });
      this.draft = this.draft ? { ...this.draft, amount } : null;
      this.set({ transaction: changed, messages: [...this.state.messages, { from: "user", text: spoken }] });
      await this.validateAndQuote(run, changed, phone, true);
    });
  }

  /** "Confirm and authorise": hand off to the provider. The microphone turns off. */
  confirm(): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "prepared" || !tx || !this.quoteId) return Promise.resolve();
    const quoteId = this.quoteId;
    return this.guarded(async (run) => {
      const confirmed = this.apply(tx, { type: "user_confirmed" });
      const source = this.source();
      const auth = await source.provider.initiateAuthorisation({ transactionId: tx.id, quoteId });
      this.check(run);
      if (!auth.ok) return this.fail(run, auth.error, true, confirmed);
      this.authorisationId = auth.value.authorisationId;
      await this.enter(run, "authentication", {
        transaction: confirmed,
        changed: false,
        authorisation: { providerName: source.name, instructions: auth.value.instructions },
        messages: [...this.state.messages, { from: "assistant", message: { kind: "auth_started", providerName: source.name } }],
      });
    });
  }

  /** Demo stand-in for the user approving on the provider's own PIN prompt. */
  approve(): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "authentication" || !tx || !this.authorisationId) return Promise.resolve();
    const authorisationId = this.authorisationId;
    return this.guarded(async (run) => {
      const source = this.source();
      source.provider.approveAuthorisation(authorisationId);
      let current = this.apply(tx, { type: "authorisation_approved", authorisationReference: authorisationId });
      this.set({ transaction: current, authorisation: null });
      await this.enter(run, "processing");

      source.provider.queueOutcome(this.state.nextOutcome);
      const submitted = await source.provider.submitTransaction(tx.id, authorisationId);
      this.check(run);
      if (!submitted.ok) return this.fail(run, submitted.error, true, current);
      const { providerReference, status } = submitted.value;
      this.record(providerReference, status, "submit_response");
      current = this.apply(current, { type: "submitted", providerReference });
      current = this.apply(current, { type: "provider_status", status, providerReference });
      await this.wait(run, 900);

      const prepared = this.state.prepared;
      const result: Result = {
        status: status === "processing" ? "pending" : status,
        providerReference,
        reason: status === "failed" ? "failed" : null,
        retryAllowed: isSafeToRetry(current),
      };
      if (status === "successful" && prepared) {
        return this.speak(run, { kind: "success", total: prepared.total, recipientName: prepared.recipientName }, "success", {
          transaction: current,
          result,
        });
      }
      const message: AssistantMessage = status === "failed" ? { kind: "failed", reason: "failed" } : { kind: "delayed" };
      await this.speak(run, message, "failure", { transaction: current, result });
    });
  }

  /** Demo stand-in for the user declining (or a wrong PIN) on the provider's prompt. */
  decline(): Promise<void> {
    const tx = this.state.transaction;
    if (this.state.phase !== "authentication" || !tx || !this.authorisationId) return Promise.resolve();
    const authorisationId = this.authorisationId;
    return this.guarded(async (run) => {
      this.source().provider.declineAuthorisation(authorisationId);
      const declined = this.apply(tx, { type: "authorisation_declined" });
      this.set({ authorisation: null });
      await this.fail(run, "declined", true, declined);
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
    if (!["pending", "unknown", "disputed"].includes(tx.status)) return Promise.resolve();
    return this.guarded(async (run) => {
      await this.enter(run, "processing");
      const response = await this.source().provider.getTransactionStatus(reference);
      this.check(run);
      if (!response.ok) return this.speak(run, { kind: "still_pending" }, "failure");
      const status = response.value.status;
      this.record(reference, status, "status_query");

      let current = tx;
      if (status === "successful" || status === "failed") {
        current =
          tx.status === "disputed"
            ? this.apply(tx, { type: "dispute_resolved", outcome: status })
            : this.apply(tx, { type: "provider_status", status, providerReference: reference });
      } else if (tx.status !== "disputed" && status !== tx.status) {
        current = this.apply(tx, { type: "provider_status", status, providerReference: reference });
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
        return this.speak(run, { kind: "success", total: prepared.total, recipientName: prepared.recipientName }, "success", {
          transaction: current,
          result,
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
    const source = this.source();
    const sourceId = this.draft?.sourceAccountId ?? DEFAULT_SOURCE_ACCOUNT;
    return buildDisputeDossier({
      transaction: tx,
      source: {
        institutionCode: `DEMO-${sourceId.split("-main")[0]?.toUpperCase() ?? "SRC"}`,
        institutionName: source.name,
        identifier: OWN_ACCOUNT_NUMBERS[sourceId] ?? "",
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
  simulateSettlement(outcome: "successful" | "failed"): void {
    const reference = this.state.transaction?.providerReference;
    if (!reference) return;
    try {
      this.source().provider.settle(reference, outcome);
    } catch {
      // Already settled: nothing to do.
    }
  }

  /** Cancel before submission. Nothing is sent. */
  cancel(): void {
    const phase = this.state.phase;
    if (!["listening", "processing", "speaking", "clarification", "prepared", "authentication"].includes(phase)) return;
    const tx = this.state.transaction;
    // Once submitted, the lifecycle refuses to cancel: only before submission.
    const cancelled = tx ? transition(tx, { type: "cancel" }) : null;
    if (cancelled && !cancelled.ok) return;
    this.run += 1; // stop any running step
    this.set({
      ...initialState(this.state.nextOutcome),
      transaction: cancelled?.ok ? cancelled.transaction : null,
      messages: [...this.state.messages, { from: "assistant", message: { kind: "cancelled" } }],
    });
  }

  /** Prototype only: show the listening state with a finished transcript. */
  previewListening(): void {
    // Drop the finished user message so the transcript is not shown twice.
    this.set({ phase: "listening", messages: this.state.messages.filter((m) => m.from !== "user") });
  }

  /** Start a new conversation. */
  reset(): void {
    this.run += 1;
    this.draft = null;
    this.set(initialState(this.state.nextOutcome));
  }

  // ---- steps --------------------------------------------------------------------

  private async prepare(run: number, phone: GhanaPhone): Promise<void> {
    if (!this.draft) return;
    this.draft = { ...this.draft, phone };
    this.txCounter += 1;
    const tx = createTransaction(`VOICE-TX-${this.txCounter}`, {
      amount: this.draft.amount,
      fee: null,
      sourceAccountId: this.draft.sourceAccountId,
      recipientId: phone.e164,
    });
    await this.validateAndQuote(run, tx, phone, false);
  }

  /** Verify the recipient with the provider and get a fee quote, then ask for confirmation. */
  private async validateAndQuote(run: number, tx: Transaction, phone: GhanaPhone, changed: boolean): Promise<void> {
    await this.enter(run, "processing", { transaction: tx });
    const source = this.source();
    let current = this.apply(tx, { type: "start_validation" });

    const recipient = await source.provider.verifyRecipient({ phoneE164: phone.e164 });
    this.check(run);
    if (!recipient.ok) return this.fail(run, recipient.error, true, this.apply(current, { type: "validation_failed", reason: recipient.error }));
    current = this.apply(current, { type: "recipient_verified" });

    const quote = await source.provider.quoteTransaction({
      transactionId: current.id,
      sourceAccountId: current.details.sourceAccountId,
      amount: current.details.amount,
      recipientPhoneE164: phone.e164,
    });
    this.check(run);
    if (!quote.ok) return this.fail(run, quote.error, true, current);
    this.quoteId = quote.value.quoteId;
    current = this.apply(current, { type: "fee_quoted", fee: quote.value.fee });
    current = this.apply(current, { type: "request_confirmation" });
    await this.wait(run, 500);

    const prepared: Prepared = {
      amount: quote.value.amount,
      fee: quote.value.fee,
      total: quote.value.total,
      recipientName: recipient.value.registeredName,
      recipientMasked: maskPhone(phone),
      network: recipient.value.network,
      sourceName: source.displayName,
    };
    const message: AssistantMessage = changed
      ? { kind: "details_changed" }
      : { kind: "confirm_summary", amount: prepared.amount, fee: prepared.fee, recipientName: prepared.recipientName, network: prepared.network };
    await this.speak(run, message, "prepared", { transaction: current, prepared, changed });
  }

  private async fail(run: number, reason: FailureReason, retryAllowed: boolean, tx?: Transaction): Promise<void> {
    await this.speak(run, { kind: "failed", reason }, "failure", {
      transaction: tx ?? this.state.transaction,
      authorisation: null,
      result: { status: "failed", providerReference: tx?.providerReference ?? null, reason, retryAllowed },
    });
  }

  /** Show the assistant speaking for a moment, then move to the next phase. */
  private async speak(run: number, message: AssistantMessage, then: Phase, patch: Partial<VoiceState> = {}): Promise<void> {
    await this.enter(run, "speaking", {
      ...patch,
      messages: [...this.state.messages, { from: "assistant", message }],
    });
    await this.wait(run, 1200);
    await this.enter(run, then);
  }

  // ---- helpers --------------------------------------------------------------------

  private record(providerReference: string, status: string, channel: ProviderCallback["channel"]): void {
    this.set({
      callbacks: [...this.state.callbacks, { receivedAt: new Date().toISOString(), providerReference, status, channel }],
    });
  }

  private source() {
    const sourceId = this.draft?.sourceAccountId ?? DEFAULT_SOURCE_ACCOUNT;
    const found = this.accountProvider.get(sourceId);
    if (!found) throw new Error(`Unknown source account ${sourceId}`);
    return found;
  }

  private apply(tx: Transaction, event: TransactionEvent): Transaction {
    const result = transition(tx, event);
    // A refused event here is a bug in this screen's flow, not a user error.
    if (!result.ok) throw new Error(`Lifecycle refused ${event.type}: ${result.message}`);
    return result.transaction;
  }

  private async guarded(work: (run: number) => Promise<void>): Promise<void> {
    this.run += 1;
    try {
      await work(this.run);
    } catch (error) {
      if (error instanceof Halt || error instanceof Aborted) return;
      throw error;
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
export async function sessionAt(phase: Phase, outcome: MockOutcome = "successful"): Promise<VoiceSession> {
  const instant = { delay: async () => {} };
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
  if (phase === "prepared") return session;
  await session.confirm();
  if (phase === "authentication") return session;
  if (phase === "failure") session.setNextOutcome(outcome === "successful" ? "failed" : outcome);
  await session.approve();
  return session;
}
