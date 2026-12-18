/**
 * Mock (simulated) financial provider.
 *
 * Behaves like a real provider closely enough to exercise every safety rule,
 * and offers test/demo controls to force outcomes:
 *   - queueOutcome("pending")      next submission stays pending (debited, not settled)
 *   - setAvailable(false)          provider outage
 *   - approveAuthorisation(id)     stands in for the user approving on the provider's prompt
 *   - settle(ref, "successful")    a pending/unknown transaction finally resolves
 *   - connect(providers)           lets automatic transfers reach accounts at other mock providers
 *
 * Everything it returns is labelled as demo. It never asks for or accepts a PIN.
 */

import { findBank } from "../banks.js";
import { add, pesewas, type Pesewas } from "../money.js";
import type { ProviderStatus } from "../lifecycle.js";
import type {
  AuthorisationRequest,
  AuthorisationResult,
  BalanceResult,
  Capability,
  FinancialProviderAdapter,
  LinkAccountRequest,
  LinkStarted,
  LinkStatus,
  MandateDebitRequest,
  MandateRequest,
  MandateResult,
  ProviderCapabilities,
  ProviderError,
  ProviderKind,
  ProviderResult,
  RecipientRequest,
  RecipientResult,
  TransactionQuote,
  TransactionRequest,
  BankAccountRequest,
  BankAccountResult,
  TransactionResult,
  TransactionStatusResult,
} from "./types.js";

/** number: the wallet or bank account number the user types to link it (fictional in the demo). */
export type MockAccount = { id: string; displayName: string; balance: Pesewas; number?: string };
export type MockRegisteredNumber = { phoneE164: string; registeredName: string; network: string };
export type FeeSchedule = { basisPoints: number; min: Pesewas; max: Pesewas };

export type MockBankAccount = { bankCode: string; accountNumber: string; accountName: string };

export type MockProviderConfig = {
  providerId: string;
  providerName: string;
  kind: ProviderKind;
  accounts: readonly MockAccount[];
  directory: readonly MockRegisteredNumber[];
  /** Bank accounts the provider can name (stands in for an account-name lookup). */
  bankDirectory?: readonly MockBankAccount[];
  fee: FeeSchedule;
  /** The most one payment may be (a made-up demo limit). No limit if absent. */
  maxPerPayment?: Pesewas;
  /** Defaults to everything except mandates. */
  capabilities?: readonly Capability[];
  /** How long a quote stays valid. Default 5 minutes. */
  quoteTtlMs?: number;
  /** Injected clock, so tests control time. */
  now?: () => Date;
};

/** The outcome a submission gets. "pending" and "unknown" debit the source but do not settle. */
export type MockOutcome = "successful" | "failed" | "pending" | "unknown";

const DEFAULT_CAPABILITIES: readonly Capability[] = [
  "link_account",
  "verify_recipient",
  "balance",
  "quote",
  "authorise",
  "submit",
  "status",
];

/**
 * Fee in whole pesewas: a percentage (in basis points, 100 = 1%) rounded UP to
 * the next pesewa, then kept between the minimum and maximum.
 */
export function calculateFee(amount: Pesewas, fee: FeeSchedule): Pesewas {
  const percentage = Math.ceil((amount * fee.basisPoints) / 10_000);
  return pesewas(Math.min(fee.max, Math.max(fee.min, percentage)));
}

type StoredQuote = { quote: TransactionQuote; sourceAccountId: string };
type StoredAuthorisation = {
  transactionId: string;
  quoteId: string;
  state: "awaiting" | "approved" | "declined";
};
type StoredSubmission = {
  providerReference: string;
  status: ProviderStatus;
  sourceAccountId: string;
  debited: Pesewas;
  /** Automatic transfers to the user's own account elsewhere: credited when it succeeds. */
  delivery?: { providerId: string; accountId: string; amount: Pesewas };
};
type StoredMandate = { sourceAccountId: string; maxAmountPerDebit: Pesewas; expiresAt: string };

export class MockProvider implements FinancialProviderAdapter {
  private readonly config: MockProviderConfig;
  private readonly capabilities: readonly Capability[];
  private readonly now: () => Date;
  private readonly balances = new Map<string, Pesewas>();
  private readonly quotes = new Map<string, StoredQuote>();
  private readonly authorisations = new Map<string, StoredAuthorisation>();
  private readonly submissions = new Map<string, StoredSubmission>();
  private readonly referenceToTransaction = new Map<string, string>();
  private readonly mandates = new Map<string, StoredMandate>();
  private readonly links = new Map<string, { accountId: string; state: "awaiting" | "approved" | "declined" }>();
  private network: Readonly<Record<string, MockProvider>> = {};
  private readonly outcomes: MockOutcome[] = [];
  private available = true;
  private counter = 0;

  constructor(config: MockProviderConfig) {
    this.config = config;
    this.capabilities = config.capabilities ?? DEFAULT_CAPABILITIES;
    this.now = config.now ?? (() => new Date());
    for (const account of config.accounts) this.balances.set(account.id, account.balance);
  }

  // ---- demo / test controls ------------------------------------------------

  setAvailable(available: boolean): void {
    this.available = available;
  }

  /** Outcomes for the next submissions, in order. Afterwards the default is "successful". */
  queueOutcome(...outcomes: MockOutcome[]): void {
    this.outcomes.push(...outcomes);
  }

  /** Stands in for the user approving on the provider's own PIN prompt. */
  approveAuthorisation(authorisationId: string): void {
    this.authorisationFor(authorisationId).state = "approved";
  }

  /** Stands in for the user approving "link this account" on the provider's own app or USSD prompt. */
  approveLink(linkId: string): void {
    this.linkFor(linkId).state = "approved";
  }

  declineLink(linkId: string): void {
    this.linkFor(linkId).state = "declined";
  }

  private linkFor(linkId: string) {
    const link = this.links.get(linkId);
    if (!link) throw new Error(`Unknown link request ${linkId}`);
    return link;
  }

  /** Stands in for the user declining, or entering a wrong PIN, on the provider's prompt. */
  declineAuthorisation(authorisationId: string): void {
    this.authorisationFor(authorisationId).state = "declined";
  }

  /** Money arrives in one of this provider's accounts (e.g. someone paid the user). Returns the new balance. */
  receive(accountId: string, amount: Pesewas): Pesewas {
    if (!this.balances.has(accountId)) throw new Error(`Unknown account ${accountId}`);
    if (amount <= 0) throw new Error("Amount must be positive");
    this.credit(accountId, amount);
    return this.balances.get(accountId) as Pesewas;
  }

  /**
   * Stands in for an agent sending a cash deposit from their float to this
   * account (approved on the agent's own phone). Uses the next queued outcome;
   * the money arrives only when successful (or when a pending one settles).
   * Asking again for the same transaction returns the same result.
   */
  agentDeposit(transactionId: string, accountId: string, amount: Pesewas): { providerReference: string; status: ProviderStatus } {
    const existing = this.submissions.get(transactionId);
    if (existing) return { providerReference: existing.providerReference, status: existing.status };
    if (!this.balances.has(accountId)) throw new Error(`Unknown account ${accountId}`);
    const status = this.outcomes.shift() ?? "successful";
    const providerReference = this.nextId("REF");
    const submission: StoredSubmission = { providerReference, status, sourceAccountId: accountId, debited: pesewas(0), delivery: { providerId: this.config.providerId, accountId, amount } };
    this.submissions.set(transactionId, submission);
    this.referenceToTransaction.set(providerReference, transactionId);
    if (status === "successful") this.deliver(submission);
    return { providerReference, status };
  }

  /** The other simulated providers, so an automatic transfer can credit the destination account. */
  connect(providers: Readonly<Record<string, MockProvider>>): void {
    this.network = providers;
  }

  /** Resolve a pending/unknown transaction. A failure refunds the debit. */
  settle(providerReference: string, outcome: "successful" | "failed"): void {
    const transactionId = this.referenceToTransaction.get(providerReference);
    const submission = transactionId ? this.submissions.get(transactionId) : undefined;
    if (!submission) throw new Error(`Unknown provider reference ${providerReference}`);
    if (submission.status !== "pending" && submission.status !== "unknown") {
      throw new Error(`Cannot settle a ${submission.status} transaction`);
    }
    if (outcome === "failed") {
      this.credit(submission.sourceAccountId, submission.debited);
      submission.debited = pesewas(0);
    }
    submission.status = outcome;
    if (outcome === "successful") this.deliver(submission);
  }

  // ---- adapter interface ----------------------------------------------------

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      providerId: this.config.providerId,
      providerName: this.config.providerName,
      kind: this.config.kind,
      capabilities: this.capabilities,
      demo: true,
      simulatedPrompt: true,
    };
  }

  async linkAccount(request: LinkAccountRequest): Promise<ProviderResult<LinkStarted>> {
    const blocked = this.guard("link_account");
    if (blocked) return blocked;
    const digits = (s: string) => s.replace(/\D/g, "").replace(/^233/, "0");
    const account =
      "accountId" in request
        ? this.config.accounts.find((a) => a.id === request.accountId)
        : this.config.accounts.find((a) => a.number !== undefined && digits(a.number) === digits(request.accountNumber));
    if (!account) return this.fail("account_not_found", `No ${this.config.providerName} account with that number.`);
    const linkId = `${this.config.providerId}-LINK-${++this.counter}`;
    this.links.set(linkId, { accountId: account.id, state: "awaiting" });
    return this.ok({
      linkId,
      status: "awaiting_approval",
      instructions: `DEMO ONLY: approve "link this account" on the simulated ${this.config.providerName} prompt. This app never asks for your PIN.`,
    });
  }

  async linkStatus(linkId: string): Promise<ProviderResult<LinkStatus>> {
    const blocked = this.guard("link_account");
    if (blocked) return blocked;
    const link = this.links.get(linkId);
    if (!link) return this.fail("account_not_found", "No such link request.");
    if (link.state !== "approved") return this.ok({ linkId, status: link.state === "awaiting" ? "awaiting_approval" : "declined" });
    const account = this.config.accounts.find((a) => a.id === link.accountId)!;
    return this.ok({ linkId, status: "approved", accountId: account.id, displayName: account.displayName });
  }

  async verifyRecipient(request: RecipientRequest): Promise<ProviderResult<RecipientResult>> {
    const blocked = this.guard("verify_recipient");
    if (blocked) return blocked;
    const entry = this.config.directory.find((d) => d.phoneE164 === request.phoneE164);
    if (!entry) return this.fail("recipient_not_found", "No registered name found for this number.");
    return this.ok({ registeredName: entry.registeredName, network: entry.network, phoneE164: entry.phoneE164 });
  }

  async verifyBankAccount(request: BankAccountRequest): Promise<ProviderResult<BankAccountResult>> {
    const blocked = this.guard("verify_recipient");
    if (blocked) return blocked;
    const bank = findBank(request.bankCode);
    if (!bank) return this.fail("invalid_request", "That bank isn't supported.");
    const entry = (this.config.bankDirectory ?? []).find((d) => d.bankCode === request.bankCode && d.accountNumber === request.accountNumber);
    if (!entry) return this.fail("recipient_not_found", "The bank has no account with that number.");
    return this.ok({ accountName: entry.accountName, bankName: bank.name });
  }

  async getBalance(accountId: string): Promise<ProviderResult<BalanceResult>> {
    const blocked = this.guard("balance");
    if (blocked) return blocked;
    const balance = this.balances.get(accountId);
    if (balance === undefined) return this.fail("account_not_found", "No such account at this provider.");
    return this.ok({ accountId, available: balance, asOf: this.now().toISOString() });
  }

  async quoteTransaction(request: TransactionRequest): Promise<ProviderResult<TransactionQuote>> {
    const blocked = this.guard("quote");
    if (blocked) return blocked;
    if (!Number.isSafeInteger(request.amount) || request.amount <= 0) {
      return this.fail("invalid_request", "Amount must be a positive number of pesewas.");
    }
    const balance = this.balances.get(request.sourceAccountId);
    if (balance === undefined) return this.fail("account_not_found", "No such account at this provider.");
    if (request.bankAccount) {
      const bank = request.bankAccount;
      if (!(this.config.bankDirectory ?? []).some((d) => d.bankCode === bank.bankCode && d.accountNumber === bank.accountNumber)) {
        return this.fail("recipient_not_found", "The bank has no account with that number.");
      }
    } else if (!request.biller && !request.cashAgent && !this.config.directory.some((d) => d.phoneE164 === request.recipientPhoneE164)) {
      return this.fail("recipient_not_found", "No registered name found for this number.");
    }

    if (this.config.maxPerPayment !== undefined && request.amount > this.config.maxPerPayment) {
      return this.fail("over_limit", "More than this account may send in one payment.");
    }
    const fee = calculateFee(request.amount, this.config.fee);
    const total = add(request.amount, fee);
    if (balance < total) return this.fail("insufficient_funds", "Balance is too low for amount plus fee.");

    const ttl = this.config.quoteTtlMs ?? 5 * 60_000;
    const quote: TransactionQuote = {
      quoteId: this.nextId("Q"),
      transactionId: request.transactionId,
      amount: request.amount,
      fee,
      total,
      expiresAt: new Date(this.now().getTime() + ttl).toISOString(),
      arrival: this.config.kind === "bank" || request.bankAccount ? "within_minutes" : "instant",
    };
    this.quotes.set(quote.quoteId, { quote, sourceAccountId: request.sourceAccountId });
    return this.ok(quote);
  }

  async initiateAuthorisation(request: AuthorisationRequest): Promise<ProviderResult<AuthorisationResult>> {
    const blocked = this.guard("authorise");
    if (blocked) return blocked;
    const stored = this.quotes.get(request.quoteId);
    if (!stored || stored.quote.transactionId !== request.transactionId) {
      return this.fail("quote_not_found", "No matching quote for this transaction.");
    }
    if (this.isExpired(stored.quote)) return this.fail("quote_expired", "The quote has expired. Get a new one.");

    const authorisationId = this.nextId("AUTH");
    this.authorisations.set(authorisationId, {
      transactionId: request.transactionId,
      quoteId: request.quoteId,
      state: "awaiting",
    });
    return this.ok({
      authorisationId,
      status: "awaiting_user_approval",
      instructions: `DEMO ONLY: approve on the simulated ${this.config.providerName} prompt. This app never asks for your PIN.`,
    });
  }

  async submitTransaction(
    transactionId: string,
    authorisationReference: string,
  ): Promise<ProviderResult<TransactionResult>> {
    const blocked = this.guard("submit");
    if (blocked) return blocked;

    // Idempotent: submitting the same transaction again returns the original
    // result and never debits twice.
    const existing = this.submissions.get(transactionId);
    if (existing) return this.ok({ providerReference: existing.providerReference, status: existing.status });

    const authorisation = this.authorisations.get(authorisationReference);
    if (!authorisation || authorisation.transactionId !== transactionId) {
      return this.fail("authorisation_not_found", "No matching authorisation for this transaction.");
    }
    if (authorisation.state === "declined") {
      return this.fail("authorisation_declined", "The user declined on the provider's prompt.");
    }
    if (authorisation.state !== "approved") {
      return this.fail("authorisation_not_approved", "Still waiting for the user to approve on the provider's prompt.");
    }
    const stored = this.quotes.get(authorisation.quoteId);
    if (!stored) return this.fail("quote_not_found", "The quote for this authorisation is missing.");
    if (this.isExpired(stored.quote)) return this.fail("quote_expired", "The quote has expired. Get a new one.");

    const balance = this.balances.get(stored.sourceAccountId) ?? pesewas(0);
    if (balance < stored.quote.total) {
      return this.fail("insufficient_funds", "Balance is too low for amount plus fee.");
    }

    const outcome = this.outcomes.shift() ?? "successful";
    const debited = outcome === "failed" ? pesewas(0) : stored.quote.total;
    this.credit(stored.sourceAccountId, pesewas(-debited));

    const providerReference = this.nextId("REF");
    this.submissions.set(transactionId, {
      providerReference,
      status: outcome,
      sourceAccountId: stored.sourceAccountId,
      debited,
    });
    this.referenceToTransaction.set(providerReference, transactionId);
    return this.ok({ providerReference, status: outcome });
  }

  async getTransactionStatus(providerReference: string): Promise<ProviderResult<TransactionStatusResult>> {
    const blocked = this.guard("status");
    if (blocked) return blocked;
    const transactionId = this.referenceToTransaction.get(providerReference);
    const submission = transactionId ? this.submissions.get(transactionId) : undefined;
    if (!submission) return this.fail("transaction_not_found", "No transaction with this reference.");
    return this.ok({ providerReference, status: submission.status });
  }

  async createMandate(request: MandateRequest): Promise<ProviderResult<MandateResult>> {
    const blocked = this.guard("mandates");
    if (blocked) return blocked;
    if (!this.balances.has(request.sourceAccountId)) {
      return this.fail("account_not_found", "No such account at this provider.");
    }
    const mandateId = this.nextId("MANDATE");
    this.mandates.set(mandateId, { sourceAccountId: request.sourceAccountId, maxAmountPerDebit: request.maxAmountPerDebit, expiresAt: request.expiresAt });
    return this.ok({ mandateId, status: "active" });
  }

  async revokeMandate(mandateId: string): Promise<ProviderResult<void>> {
    const blocked = this.guard("mandates");
    if (blocked) return blocked;
    if (!this.mandates.delete(mandateId)) return this.fail("mandate_not_found", "No such mandate.");
    return this.ok(undefined);
  }

  async debitUnderMandate(request: MandateDebitRequest): Promise<ProviderResult<TransactionResult>> {
    const blocked = this.guard("mandates");
    if (blocked) return blocked;

    // Idempotent: the same transaction never debits twice.
    const existing = this.submissions.get(request.transactionId);
    if (existing) return this.ok({ providerReference: existing.providerReference, status: existing.status });

    const mandate = this.mandates.get(request.mandateId);
    if (!mandate || mandate.sourceAccountId !== request.sourceAccountId) return this.fail("mandate_not_found", "No such mandate for this account.");
    if (this.now().getTime() >= new Date(mandate.expiresAt).getTime()) return this.fail("mandate_expired", "The standing approval has ended.");
    if (request.amount <= 0) return this.fail("invalid_request", "Amount must be positive.");
    if (request.amount > mandate.maxAmountPerDebit) return this.fail("mandate_limit_exceeded", "More than the standing approval allows per debit.");
    const fee = calculateFee(request.amount, this.config.fee);
    if (fee !== request.fee) return this.fail("fee_changed", "The fee is different from the one expected.");
    if (!this.network[request.destination.providerId]?.hasAccount(request.destination.accountId)) {
      return this.fail("account_not_found", "The destination account can't be reached.");
    }
    const total = add(request.amount, fee);
    if ((this.balances.get(request.sourceAccountId) ?? pesewas(0)) < total) return this.fail("insufficient_funds", "Balance is too low for amount plus fee.");

    const outcome = this.outcomes.shift() ?? "successful";
    const debited = outcome === "failed" ? pesewas(0) : total;
    this.credit(request.sourceAccountId, pesewas(-debited));
    const providerReference = this.nextId("REF");
    const submission: StoredSubmission = {
      providerReference,
      status: outcome,
      sourceAccountId: request.sourceAccountId,
      debited,
      delivery: { ...request.destination, amount: request.amount },
    };
    this.submissions.set(request.transactionId, submission);
    this.referenceToTransaction.set(providerReference, request.transactionId);
    if (outcome === "successful") this.deliver(submission);
    return this.ok({ providerReference, status: outcome });
  }

  hasAccount(accountId: string): boolean {
    return this.balances.has(accountId);
  }

  // ---- helpers --------------------------------------------------------------

  private guard(capability: Capability): ProviderResult<never> | null {
    if (!this.capabilities.includes(capability)) {
      return this.fail("unsupported_capability", `${this.config.providerName} does not support "${capability}".`);
    }
    if (!this.available) {
      return this.fail("provider_unavailable", `${this.config.providerName} is currently unavailable.`);
    }
    return null;
  }

  private authorisationFor(authorisationId: string): StoredAuthorisation {
    const authorisation = this.authorisations.get(authorisationId);
    if (!authorisation) throw new Error(`Unknown authorisation ${authorisationId}`);
    return authorisation;
  }

  /** An automatic transfer succeeded: the money arrives at the destination provider (once). */
  private deliver(submission: StoredSubmission): void {
    if (!submission.delivery) return;
    const { providerId, accountId, amount } = submission.delivery;
    delete submission.delivery;
    if (providerId === this.config.providerId) this.credit(accountId, amount);
    else this.network[providerId]?.receive(accountId, amount);
  }

  private credit(accountId: string, amount: Pesewas): void {
    this.balances.set(accountId, add(this.balances.get(accountId) ?? pesewas(0), amount));
  }

  private isExpired(quote: TransactionQuote): boolean {
    return this.now().getTime() > new Date(quote.expiresAt).getTime();
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `DEMO-${this.config.providerId.toUpperCase()}-${prefix}-${this.counter}`;
  }

  private ok<T>(value: T): ProviderResult<T> {
    return { ok: true, value };
  }

  private fail(error: ProviderError, message: string): { ok: false; error: ProviderError; message: string } {
    return { ok: false, error, message };
  }
}
