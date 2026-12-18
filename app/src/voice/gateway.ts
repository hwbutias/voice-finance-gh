/**
 * How the voice assistant reaches payments. Two versions with the same shape:
 *
 *   LocalGateway  in-browser mock providers + the lifecycle (works offline, no server)
 *   ApiGateway    the development API server (data is saved in its database)
 *
 * The session (session.ts) only talks to this interface, so the conversation
 * logic and screens are the same either way.
 *
 * approveOnProvider / declineOnProvider / settle / nextOutcome are DEMO
 * controls: they stand in for the user on the provider's own prompt and for
 * the network. A real app never calls them.
 */

import { LIVE } from "../live";
import { LocalSafety } from "../safety/store";
import { bankRecipientId, maskAccount } from "../../../src/banks.js";
import { createTransaction, transition, type ProviderStatus, type Transaction, type TransactionEvent, type TransactionStatus } from "../../../src/lifecycle.js";
import { add, pesewas, type Pesewas } from "../../../src/money.js";
import { maskPhone, type GhanaPhone } from "../../../src/phone.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { MockProvider, type MockOutcome } from "../../../src/provider/mock.js";
import type { ProviderError } from "../../../src/provider/types.js";
import { compareRoutes, type Route } from "../../../src/routing.js";
import { assessPayment, pastStatus, type PastPayment, type RiskAssessment, type RiskHints } from "../../../src/risk.js";
import { toRoute, type RouteRow } from "../api/routes";
import type { Receipt } from "../../../src/receipts.js";
import { ApiClient, type ApiAnswer as ClientAnswer, type Fetch } from "../api/client";
import { maskNumber } from "../accounts/store";
import { completedAt, LocalReceipts } from "../receipts/local";

export type Quote = {
  transaction: Transaction;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  recipientName: string;
  recipientMasked: string;
  network: string;
  /** Set for a bank account (recipientMasked is then the account's last digits, network the bank). */
  bank?: true;
  /** FRAUD-001: the check on this payment; null if none was made. acknowledged: the user said they checked. */
  risk: PaymentRisk | null;
  /** The reference the provider was given ("Buy food"), or null. */
  note?: string | null;
};

export type PaymentRisk = RiskAssessment & { acknowledged: boolean };
export type ScamReportReason = "scam_warning" | "pressured" | "unknown_person" | "other";

/** Who a transfer goes to: a mobile money number, or a bank account (REC-07). */
export type Payee = { kind: "phone"; phone: GhanaPhone } | { kind: "bank"; bankCode: string; accountNumber: string };

export const phonePayee = (phone: GhanaPhone): Payee => ({ kind: "phone", phone });

export type GatewayFailure = { ok: false; reason: ProviderError | "failed" | "risk_acknowledgement_required" | "sending_paused" | "offline"; transaction?: Transaction };
export type GatewayResult<T> = ({ ok: true } & T) | GatewayFailure;

/** One account's balance, or null when its provider could not be reached. */
export type BalanceLine = { accountId: string; name: string; available: Pesewas | null };

export interface PaymentGateway {
  readonly mode: "local" | "api";
  /** Read-only: the user's balances, account by account. */
  balances(): Promise<BalanceLine[]>;
  /** The account's display name, its provider's name (e.g. "Telecel Cash") and its number for the dossier (masked or not; the dossier masks it). */
  accountInfo(accountId: string): Promise<{ account: string; provider: string; identifier: string }>;
  /** The network a number is on now (for "which Ama?"), or null if unknown. */
  lookupNetwork(sourceAccountId: string, phone: GhanaPhone): Promise<string | null>;
  /** The provider's registered name and network for a number (REC-04), or null if not found. Never invented. */
  lookupRecipient(sourceAccountId: string, phone: GhanaPhone): Promise<{ name: string; network: string } | null>;
  /**
   * ROUTE-001: every account's provider quotes this payment; best first. Read-only.
   * defaultAccountId: the user's default (wins a tie); the API server knows it already.
   */
  routes(payee: Payee, amount: Pesewas, defaultAccountId: string | null): Promise<Route[]>;
  /** Verify the recipient, get the fee, check for scam signs (FRAUD-001), ask to confirm. */
  prepare(input: { sourceAccountId: string; payee: Payee; amount: Pesewas; riskHints?: RiskHints; note?: string }): Promise<GatewayResult<Quote>>;
  /** Change the amount: voids the confirmation and re-quotes. */
  changeAmount(tx: Transaction, amount: Pesewas, payee: Payee): Promise<GatewayResult<Quote>>;
  /**
   * The user confirms what they saw; the provider's own approval prompt starts.
   * riskAcknowledged: the user ticked "I've checked" on a scam warning (required for a high one).
   */
  confirmAndAuthorise(tx: Transaction, riskAcknowledged?: boolean): Promise<GatewayResult<{ transaction: Transaction; instructions: string; simulatedPrompt: boolean }>>;
  /** FRAUD-001: report the payment as a possible scam. Stops it if it hasn't been sent. */
  reportScam(tx: Transaction, reason: ScamReportReason): Promise<{ reported: boolean; stopped: boolean; transaction: Transaction }>;
  /** Submit after the provider says the user approved; "declined" fails it. */
  submit(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus | "declined" }>>;
  /** Ask the provider for the latest status. */
  status(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus }>>;
  /** Cancel before submission. */
  cancel(tx: Transaction): Promise<void>;
  /** The receipt of a successful payment (TXN-07); null before the provider confirms success. */
  receipt(tx: Transaction): Promise<Receipt | null>;

  // ---- demo controls ----
  approveOnProvider(tx: Transaction): Promise<void>;
  declineOnProvider(tx: Transaction): Promise<void>;
  setNextOutcome(tx: Transaction, outcome: MockOutcome): Promise<void>;
  settle(tx: Transaction, outcome: "successful" | "failed"): Promise<void>;
}

// ---------------------------------------------------------------------------
// Local: everything in the browser
// ---------------------------------------------------------------------------

/** The demo user's own wallet numbers (fictional), used for the dossier's masked source. */
const OWN_ACCOUNT_NUMBERS: Record<string, string> = {
  "telecel-cash-main": "020 765 4321",
  "mtn-momo-main": "024 765 4321",
  "at-money-main": "026 765 4321",
  "gcb-savings": "1021304050607",
};

export class LocalGateway implements PaymentGateway {
  readonly mode = "local" as const;
  private readonly accounts = new Map<string, { provider: MockProvider; providerName: string; displayName: string }>();
  private readonly quotes = new Map<string, string>();
  private readonly receipts = new LocalReceipts();
  private readonly authorisations = new Map<string, string>();
  /** Who each payment went to, as verified (for its receipt). */
  private readonly payees = new Map<string, { name: string; masked: string; via: string; bank: boolean }>();
  private counter = 0;
  /** FRAUD-001: this device's payments (for the checks), each payment's latest check, and reports made. */
  private readonly history = new Map<string, PastPayment>();
  private readonly risks = new Map<string, PaymentRisk>();
  readonly reports: { transactionId: string; reason: ScamReportReason }[] = [];
  /** Quotes asked for only to compare routes (never prepared or sent). */
  private routeChecks = 0;

  /** FRAUD-001: pauses and declined approvals, shared with the demo's bills and cash. */
  constructor(readonly safety: LocalSafety = new LocalSafety()) {
    for (const config of DEMO_PROVIDERS) {
      const provider = new MockProvider(config);
      for (const account of config.accounts) {
        this.accounts.set(account.id, { provider, providerName: config.providerName, displayName: account.displayName });
      }
    }
  }

  async balances(): Promise<BalanceLine[]> {
    return Promise.all(
      [...this.accounts.entries()].map(async ([accountId, a]) => {
        const r = await a.provider.getBalance(accountId);
        return { accountId, name: a.displayName, available: r.ok ? r.value.available : null };
      }),
    );
  }

  async accountInfo(accountId: string) {
    const a = this.account(accountId);
    return { account: a.displayName, provider: a.providerName, identifier: OWN_ACCOUNT_NUMBERS[accountId] ?? "" };
  }

  async lookupNetwork(sourceAccountId: string, phone: GhanaPhone) {
    return (await this.lookupRecipient(sourceAccountId, phone))?.network ?? null;
  }

  async lookupRecipient(sourceAccountId: string, phone: GhanaPhone) {
    const found = await this.account(sourceAccountId).provider.verifyRecipient({ phoneE164: phone.e164 });
    return found.ok ? { name: found.value.registeredName, network: found.value.network } : null;
  }

  async routes(payee: Payee, amount: Pesewas, defaultAccountId: string | null): Promise<Route[]> {
    const to = payee.kind === "phone" ? { recipientPhoneE164: payee.phone.e164 } : { recipientPhoneE164: "", bankAccount: { bankCode: payee.bankCode, accountNumber: payee.accountNumber } };
    const inputs = await Promise.all(
      [...this.accounts.entries()].map(async ([accountId, a]) => {
        this.routeChecks += 1;
        const [balance, quote] = await Promise.all([
          a.provider.getBalance(accountId),
          a.provider.quoteTransaction({ transactionId: `ROUTE-CHECK-${this.routeChecks}`, sourceAccountId: accountId, amount, ...to }),
        ]);
        return {
          accountId,
          name: a.displayName,
          available: balance.ok ? balance.value.available : null,
          quote: quote.ok ? { ok: true as const, fee: quote.value.fee, arrival: quote.value.arrival ?? null } : { ok: false as const, error: quote.error },
          isDefault: accountId === defaultAccountId,
        };
      }),
    );
    return compareRoutes(inputs, amount);
  }

  async prepare(input: { sourceAccountId: string; payee: Payee; amount: Pesewas; riskHints?: RiskHints; note?: string }): Promise<GatewayResult<Quote>> {
    if (this.safety.activePause()) return { ok: false, reason: "sending_paused" };
    this.counter += 1;
    const p = input.payee;
    const recipientId = p.kind === "phone" ? p.phone.e164 : bankRecipientId({ bankCode: p.bankCode, accountNumber: p.accountNumber });
    const tx = createTransaction(`VOICE-TX-${this.counter}`, { amount: input.amount, fee: null, sourceAccountId: input.sourceAccountId, recipientId });
    return this.quote(tx, p, input.riskHints ?? { scam: null, nameMismatch: false });
  }

  async changeAmount(tx: Transaction, amount: Pesewas, payee: Payee) {
    // A new check; a scam warning carries over.
    const before = this.risks.get(tx.id);
    const scam = before?.signals.find((x) => x.code === "scam_words");
    return this.quote(apply(tx, { type: "change_details", changes: { amount } }), payee, { scam: scam?.code === "scam_words" ? scam.pattern : null, nameMismatch: false });
  }

  async confirmAndAuthorise(tx: Transaction, riskAcknowledged = false): Promise<GatewayResult<{ transaction: Transaction; instructions: string; simulatedPrompt: boolean }>> {
    const quoteId = this.quotes.get(tx.id);
    if (!quoteId) return { ok: false, reason: "quote_not_found", transaction: tx };
    if (this.safety.activePause()) return { ok: false, reason: "sending_paused", transaction: tx };
    // FRAUD-001: the same rule as the server: a high warning must be acknowledged.
    const risk = this.risks.get(tx.id);
    if (risk?.level === "high" && !risk.acknowledged) {
      if (!riskAcknowledged) return { ok: false, reason: "risk_acknowledgement_required", transaction: tx };
      this.risks.set(tx.id, { ...risk, acknowledged: true });
    }
    const confirmed = this.seen(apply(tx, { type: "user_confirmed" }));
    const auth = await this.account(tx.details.sourceAccountId).provider.initiateAuthorisation({ transactionId: tx.id, quoteId });
    if (!auth.ok) return { ok: false, reason: auth.error, transaction: confirmed };
    this.authorisations.set(tx.id, auth.value.authorisationId);
    const simulatedPrompt = (await this.account(tx.details.sourceAccountId).provider.getCapabilities()).simulatedPrompt === true;
    return { ok: true, transaction: confirmed, instructions: auth.value.instructions, simulatedPrompt };
  }

  async submit(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus | "declined" }>> {
    const authorisationId = this.authorisations.get(tx.id);
    if (!authorisationId) return { ok: false, reason: "authorisation_not_found", transaction: tx };
    const result = await this.account(tx.details.sourceAccountId).provider.submitTransaction(tx.id, authorisationId);
    if (!result.ok) {
      if (result.error === "authorisation_declined") {
        this.safety.declined(); // several in a short time pause sending, as on the server
        return { ok: true, transaction: this.seen(apply(tx, { type: "authorisation_declined" })), status: "declined" };
      }
      return { ok: false, reason: result.error, transaction: tx };
    }
    const { providerReference, status } = result.value;
    let current = apply(tx, { type: "authorisation_approved", authorisationReference: authorisationId });
    current = apply(current, { type: "submitted", providerReference });
    current = this.seen(apply(current, { type: "provider_status", status, providerReference }));
    return { ok: true, transaction: current, status };
  }

  async status(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus }>> {
    const reference = tx.providerReference;
    if (!reference) return { ok: false, reason: "transaction_not_found", transaction: tx };
    const result = await this.account(tx.details.sourceAccountId).provider.getTransactionStatus(reference);
    if (!result.ok) return { ok: false, reason: result.error, transaction: tx };
    const status = result.value.status;
    const updated = this.seen(status === tx.status || tx.status === "disputed" ? tx : apply(tx, { type: "provider_status", status, providerReference: reference }));
    return { ok: true, transaction: updated, status };
  }

  async cancel(): Promise<void> {
    // Nothing was sent to the provider before submission; the session records the cancellation.
  }

  async reportScam(tx: Transaction, reason: ScamReportReason) {
    // In the browser demo the report stays in this tab (no review team to send it to).
    const cancelled = transition(tx, { type: "cancel" });
    this.reports.push({ transactionId: tx.id, reason });
    this.safety.addReport(reason, tx.id);
    return { reported: true, stopped: cancelled.ok, transaction: cancelled.ok ? cancelled.transaction : tx };
  }

  async receipt(tx: Transaction): Promise<Receipt | null> {
    const payee = this.payees.get(tx.id);
    if (tx.status !== "successful" || !payee) return null;
    const own = OWN_ACCOUNT_NUMBERS[tx.details.sourceAccountId];
    return this.receipts.issue({
      transaction_id: tx.id,
      amount_minor: tx.details.amount,
      fee_minor: tx.details.fee ?? 0,
      from: { name: this.account(tx.details.sourceAccountId).displayName, masked: own ? maskNumber(own) : "" },
      to: { name: payee.name, masked: payee.masked, via: payee.via },
      bill: null,
      provider_reference: tx.providerReference,
      completed_at: completedAt(tx.history),
      bank: payee.bank,
    });
  }

  async approveOnProvider(tx: Transaction) {
    const id = this.authorisations.get(tx.id);
    if (id) this.account(tx.details.sourceAccountId).provider.approveAuthorisation(id);
  }

  async declineOnProvider(tx: Transaction) {
    const id = this.authorisations.get(tx.id);
    if (id) this.account(tx.details.sourceAccountId).provider.declineAuthorisation(id);
  }

  async setNextOutcome(tx: Transaction, outcome: MockOutcome) {
    this.account(tx.details.sourceAccountId).provider.queueOutcome(outcome);
  }

  async settle(tx: Transaction, outcome: "successful" | "failed") {
    if (!tx.providerReference) return;
    try {
      this.account(tx.details.sourceAccountId).provider.settle(tx.providerReference, outcome);
    } catch {
      // Already settled.
    }
  }

  /** Keep the latest state of a payment for the scam checks' history. */
  private seen(tx: Transaction): Transaction {
    const first = this.history.get(tx.id)?.at ?? new Date().toISOString();
    this.history.set(tx.id, { recipientId: tx.details.recipientId, amount: tx.details.amount, at: first, status: pastStatus(tx.status) });
    return tx;
  }

  private async quote(tx: Transaction, payee: Payee, hints: RiskHints): Promise<GatewayResult<Quote>> {
    const { provider } = this.account(tx.details.sourceAccountId);
    let current = apply(tx, { type: "start_validation" });
    // A bank names the account holder; a mobile money provider names the number's owner.
    const recipient =
      payee.kind === "bank"
        ? await provider.verifyBankAccount({ bankCode: payee.bankCode, accountNumber: payee.accountNumber }).then((r) => (r.ok ? { ok: true as const, name: r.value.accountName, network: r.value.bankName } : r))
        : await provider.verifyRecipient({ phoneE164: payee.phone.e164 }).then((r) => (r.ok ? { ok: true as const, name: r.value.registeredName, network: r.value.network } : r));
    if (!recipient.ok) return { ok: false, reason: recipient.error, transaction: apply(current, { type: "validation_failed", reason: recipient.error }) };
    current = apply(current, { type: "recipient_verified" });
    const quote = await provider.quoteTransaction({
      transactionId: current.id,
      sourceAccountId: current.details.sourceAccountId,
      amount: current.details.amount,
      recipientPhoneE164: payee.kind === "phone" ? payee.phone.e164 : "",
      ...(payee.kind === "bank" ? { bankAccount: { bankCode: payee.bankCode, accountNumber: payee.accountNumber } } : {}),
    });
    if (!quote.ok) return { ok: false, reason: quote.error, transaction: current };
    this.quotes.set(current.id, quote.value.quoteId);
    const masked = payee.kind === "phone" ? maskPhone(payee.phone) : maskAccount(payee.accountNumber);
    this.payees.set(current.id, { name: recipient.name, masked, via: recipient.network, bank: payee.kind === "bank" });
    current = apply(current, { type: "fee_quoted", fee: quote.value.fee });
    current = apply(current, { type: "request_confirmation" });
    const past = [...this.history.entries()].filter(([id]) => id !== current.id).map(([, p]) => p);
    const security = { newDeviceHours: null, failedSignIns: 0, declines: this.safety.recentDeclines() }; // no sign-in in the demo
    const risk = { ...assessPayment({ recipientId: current.details.recipientId, amount: current.details.amount, now: new Date(), history: past, hints, security }), acknowledged: false };
    this.risks.set(current.id, risk);
    this.seen(current);
    return {
      ok: true,
      transaction: current,
      risk,
      amount: quote.value.amount,
      fee: quote.value.fee,
      total: quote.value.total,
      recipientName: recipient.name,
      recipientMasked: masked,
      network: recipient.network,
      ...(payee.kind === "bank" ? { bank: true as const } : {}),
    };
  }

  private account(id: string) {
    const found = this.accounts.get(id);
    if (!found) throw new Error(`Unknown account ${id}`);
    return found;
  }
}

function apply(tx: Transaction, event: TransactionEvent): Transaction {
  const result = transition(tx, event);
  // A refused event here is a bug in this flow, not a user error.
  if (!result.ok) throw new Error(`Lifecycle refused ${event.type}: ${result.message}`);
  return result.transaction;
}

// ---------------------------------------------------------------------------
// API: the development server
// ---------------------------------------------------------------------------

type TxView = {
  /** The reference the provider was given, if any. */
  note?: string | null;
  id: string;
  status: TransactionStatus;
  amount_minor: number;
  fee_minor: number | null;
  total_minor: number | null;
  source: { account_id: string; name: string } | null;
  recipient: { name: string | null; network: string | null; phone_masked: string | null };
  bank?: { bank_code: string; bank_name: string | null; account_masked: string };
  confirmed: boolean;
  provider_reference: string | null;
  history: Transaction["history"];
  risk?: PaymentRisk | null;
};


export class ApiGateway implements PaymentGateway {
  readonly mode = "api" as const;
  private accounts: Promise<Map<string, { name: string; providerId: string; masked: string }>> | null = null;

  /**
   * @param baseUrl "/api" in the browser (the Vite proxy adds sign-in); a full URL in tests.
   * @param headers extra headers, e.g. Authorization in tests.
   */
  private readonly client: ApiClient;

  constructor(baseUrl = "/api", headers: Record<string, string> = {}, fetchFn?: Fetch) {
    this.client = new ApiClient(baseUrl, headers, fetchFn);
  }

  async balances(): Promise<BalanceLine[]> {
    type Row = { account_id: string; name: string; status: string; available_minor?: number };
    const r = await this.client.call<{ accounts: Row[] }>("GET", "/balances");
    if (!r.ok) throw new Error(`balances: ${r.error}`);
    return r.body.accounts.map((a) => ({
      accountId: a.account_id,
      name: a.name,
      available: a.status === "available" && typeof a.available_minor === "number" ? pesewas(a.available_minor) : null,
    }));
  }

  async accountInfo(accountId: string) {
    const account = (await this.loadAccounts()).get(accountId);
    const provider = DEMO_PROVIDERS.find((p) => p.providerId === account?.providerId)?.providerName ?? account?.name ?? accountId;
    return { account: account?.name ?? accountId, provider, identifier: account?.masked ?? "" };
  }

  async lookupNetwork(sourceAccountId: string, phone: GhanaPhone) {
    return (await this.lookupRecipient(sourceAccountId, phone))?.network ?? null;
  }

  async lookupRecipient(sourceAccountId: string, phone: GhanaPhone) {
    const r = await this.call<{ name: string; network: string }>("POST", "/recipients/verify", { source_account_id: sourceAccountId, phone: phone.e164 });
    return r.ok ? { name: r.body.name, network: r.body.network } : null;
  }

  async routes(payee: Payee, amount: Pesewas): Promise<Route[]> {
    const recipient = payee.kind === "phone" ? { recipient_phone: payee.phone.e164 } : { recipient_bank: { bank_code: payee.bankCode, account_number: payee.accountNumber } };
    const r = await this.call<{ routes: RouteRow[] }>("POST", "/payments/routes", { ...recipient, amount_minor: amount });
    return r.ok ? r.body.routes.map(toRoute) : [];
  }

  async prepare(input: { sourceAccountId: string; payee: Payee; amount: Pesewas; riskHints?: RiskHints; note?: string }) {
    const p = input.payee;
    const recipient = p.kind === "phone" ? { recipient_phone: p.phone.e164 } : { recipient_bank: { bank_code: p.bankCode, account_number: p.accountNumber } };
    const hints = input.riskHints ? { risk_hints: { scam: input.riskHints.scam, name_mismatch: input.riskHints.nameMismatch } } : {};
    const r = await this.call<TxView>(
      "POST",
      "/transactions/prepare",
      { source_account_id: input.sourceAccountId, ...recipient, amount_minor: input.amount, ...hints, ...(input.note ? { note: input.note } : {}) },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    return this.toQuote(r);
  }

  async changeAmount(tx: Transaction, amount: Pesewas) {
    return this.toQuote(await this.call<TxView>("POST", `/transactions/${tx.id}/change`, { amount_minor: amount }));
  }

  async confirmAndAuthorise(tx: Transaction, riskAcknowledged = false): Promise<GatewayResult<{ transaction: Transaction; instructions: string; simulatedPrompt: boolean }>> {
    const confirmed = await this.call<TxView>("POST", `/transactions/${tx.id}/confirm`, {
      amount_minor: tx.details.amount,
      fee_minor: tx.details.fee,
      ...(riskAcknowledged ? { risk_acknowledged: true } : {}),
    });
    if (!confirmed.ok) return this.failure(confirmed, tx);
    const auth = await this.call<TxView & { instructions: string | null; simulated_prompt?: boolean }>("POST", `/transactions/${tx.id}/authorise`);
    if (!auth.ok) return this.failure(auth, toTransaction(confirmed.body));
    // Older servers don't say: their providers were all simulated.
    return { ok: true, transaction: toTransaction(auth.body), instructions: auth.body.instructions ?? "", simulatedPrompt: LIVE ? false : (auth.body.simulated_prompt ?? true) };
  }

  async submit(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus | "declined" }>> {
    const r = await this.call<TxView & { waiting_for_approval?: boolean }>("POST", `/transactions/${tx.id}/submit`);
    if (!r.ok) return this.failure(r, tx);
    const transaction = toTransaction(r.body);
    if (r.body.waiting_for_approval) return { ok: false, reason: "authorisation_not_approved", transaction };
    if (transaction.status === "failed" && transaction.providerReference === null) return { ok: true, transaction, status: "declined" };
    return { ok: true, transaction, status: providerStatusOf(transaction.status) };
  }

  async status(tx: Transaction): Promise<GatewayResult<{ transaction: Transaction; status: ProviderStatus }>> {
    const r = await this.call<TxView>("GET", `/transactions/${tx.id}/status`);
    if (!r.ok) return this.failure(r, tx);
    const transaction = toTransaction(r.body);
    return { ok: true, transaction, status: providerStatusOf(transaction.status) };
  }

  async cancel(tx: Transaction) {
    await this.call("POST", `/transactions/${tx.id}/cancel`);
  }

  async reportScam(tx: Transaction, reason: ScamReportReason) {
    const r = await this.call<{ stopped: boolean; transaction: TxView }>("POST", `/transactions/${tx.id}/report-scam`, { reason });
    return r.ok ? { reported: true, stopped: r.body.stopped, transaction: toTransaction(r.body.transaction) } : { reported: false, stopped: false, transaction: tx };
  }

  async receipt(tx: Transaction): Promise<Receipt | null> {
    const r = await this.call<Receipt>("GET", `/transactions/${tx.id}/receipt`);
    return r.ok ? r.body : null;
  }

  async approveOnProvider(tx: Transaction) {
    await this.call("POST", `/dev/transactions/${tx.id}/approve`);
  }

  async declineOnProvider(tx: Transaction) {
    await this.call("POST", `/dev/transactions/${tx.id}/decline`);
  }

  async setNextOutcome(tx: Transaction, outcome: MockOutcome) {
    await this.call("POST", `/dev/transactions/${tx.id}/next-outcome`, { outcome });
  }

  async settle(tx: Transaction, outcome: "successful" | "failed") {
    await this.call("POST", `/dev/transactions/${tx.id}/settle/${outcome}`);
  }

  /** True if the API answers with this sign-in. */
  reachable(): Promise<boolean> {
    return this.client.reachable();
  }

  // ---- helpers ------------------------------------------------------------------

  private loadAccounts() {
    this.accounts ??= this.call<{ accounts: Array<{ id: string; name: string; provider_id: string; masked: string }> }>("GET", "/accounts").then(
      (r) => new Map(r.ok ? r.body.accounts.map((a) => [a.id, { name: a.name, providerId: a.provider_id, masked: a.masked }]) : []),
    );
    return this.accounts;
  }

  private toQuote(r: ApiAnswer<TxView>): GatewayResult<Quote> {
    if (!r.ok) return this.failure(r);
    const v = r.body;
    if (v.fee_minor === null || v.total_minor === null) return { ok: false, reason: "failed", transaction: toTransaction(v) };
    return {
      ok: true,
      transaction: toTransaction(v),
      amount: pesewas(v.amount_minor),
      fee: pesewas(v.fee_minor),
      total: add(pesewas(v.amount_minor), pesewas(v.fee_minor)),
      recipientName: v.recipient.name ?? "",
      recipientMasked: v.bank?.account_masked ?? v.recipient.phone_masked ?? "",
      network: v.recipient.network ?? "",
      ...(v.bank ? { bank: true as const } : {}),
      risk: v.risk ?? null,
      note: v.note ?? null,
    };
  }

  private failure(r: Extract<ApiAnswer<unknown>, { ok: false }>, fallback?: Transaction): GatewayFailure {
    const known: ReadonlyArray<string> = [
      "provider_unavailable", "recipient_not_found", "insufficient_funds", "over_limit", "risk_acknowledgement_required", "quote_expired", "quote_not_found", "authorisation_not_found",
      "authorisation_not_approved", "authorisation_declined", "account_not_found", "invalid_request", "transaction_not_found", "unsupported_capability", "sending_paused",
    ];
    const reason = (known.includes(r.error) ? r.error : "failed") as GatewayFailure["reason"];
    const transaction = r.transaction ? toTransaction(r.transaction) : fallback;
    return transaction ? { ok: false, reason, transaction } : { ok: false, reason };
  }

  private async call<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<ApiAnswer<T>> {
    const r: ClientAnswer<T> = await this.client.call<T>(method, path, body, extraHeaders);
    return r.ok ? r : { ok: false, status: r.status, error: r.error, transaction: (r.body.transaction as TxView | undefined) ?? null };
  }
}

type ApiAnswer<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; transaction: TxView | null };

/** The API's view as a lifecycle Transaction (for the timeline and dossier). The recipient is masked. */
function toTransaction(v: TxView): Transaction {
  const details = {
    amount: pesewas(v.amount_minor),
    fee: v.fee_minor === null ? null : pesewas(v.fee_minor),
    sourceAccountId: v.source?.account_id ?? "",
    recipientId: v.bank?.account_masked ?? v.recipient.phone_masked ?? "",
  };
  return {
    id: v.id,
    status: v.status,
    details,
    confirmedDetails: v.confirmed ? details : null,
    authorisationReference: null,
    providerReference: v.provider_reference,
    history: v.history,
  };
}

function providerStatusOf(status: TransactionStatus): ProviderStatus {
  return status === "successful" || status === "failed" || status === "pending" || status === "unknown" || status === "processing" ? status : "pending";
}
