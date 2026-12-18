/**
 * Financial provider adapter interface (PRD §28.4, §31).
 *
 * Every provider (MTN MoMo, Telecel Cash, a bank, an aggregator such as Kowri
 * or Hubtel) is reached through this one interface, so a real adapter can
 * replace the mock without changing the assistant, transaction engine or UI.
 *
 * Security: no method accepts a PIN, password or OTP. Authorisation happens on
 * the provider's own prompt (STK push, USSD, banking app); we only ever see a
 * reference saying whether the user approved.
 *
 * Small change from the PRD sketch: initiateAuthorisation takes the quote ID as
 * well, so the provider authorises exactly the amount and fee it quoted.
 */

import type { Pesewas } from "../money.js";
import type { ProviderStatus } from "../lifecycle.js";

export type Capability =
  | "link_account"
  | "verify_recipient"
  | "balance"
  | "quote"
  | "authorise"
  | "submit"
  | "status"
  | "mandates";

export type ProviderKind = "mobile_money" | "bank";

export type ProviderCapabilities = {
  providerId: string;
  providerName: string;
  kind: ProviderKind;
  capabilities: readonly Capability[];
  /** True for simulated providers; the UI must show a Demo badge. */
  demo: boolean;
  /**
   * True when the approval prompt is a development stand-in (answered with the app's
   * "simulate" buttons). False or absent: the user approves on the provider's real prompt
   * (a sandbox or live provider), and the app can only check whether they have.
   */
  simulatedPrompt?: boolean;
};

export type ProviderError =
  | "unsupported_capability"
  | "provider_unavailable"
  | "account_not_found"
  | "recipient_not_found"
  | "insufficient_funds"
  | "invalid_request"
  | "quote_not_found"
  | "quote_expired"
  | "authorisation_not_found"
  /** The user has not answered the provider's prompt yet: keep waiting. */
  | "authorisation_not_approved"
  /** The user refused on the provider's prompt: this payment cannot go ahead. */
  | "authorisation_declined"
  | "transaction_not_found"
  | "mandate_not_found"
  /** The standing approval has ended: the user must approve the rule again. */
  | "mandate_expired"
  /** More than the standing approval allows per debit. */
  | "mandate_limit_exceeded"
  /** More than this account may send in one payment. */
  | "over_limit"
  /** The provider's fee is not the fee we expected (and showed): don't go ahead. */
  | "fee_changed";

export type ProviderResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ProviderError; message: string };

/**
 * Linking proves the account is the user's: the provider asks the user to
 * approve on its own app or USSD prompt. This app never sees a PIN or OTP.
 * Ask by the number the user typed, or by the provider's reference (reconnecting).
 */
export type LinkAccountRequest = { accountNumber: string } | { accountId: string };
export type LinkStarted = {
  linkId: string;
  status: "awaiting_approval";
  instructions: string;
  /**
   * True when linking only checks the number is an active account, and ownership is proven
   * on every payment by the provider's own prompt (MTN). The app must not say "confirmed yours".
   */
  ownershipOnEachPayment?: boolean;
};
export type LinkStatus =
  | { linkId: string; status: "awaiting_approval" | "declined" }
  | { linkId: string; status: "approved"; accountId: string; displayName: string };

export type RecipientRequest = { phoneE164: string };
/** A bank account to pay (PRD REC-07). */
export type BankAccountRequest = { bankCode: string; accountNumber: string };
export type BankAccountResult = {
  /** The account holder's name at the bank. Never guessed or invented. */
  accountName: string;
  bankName: string;
};
export type RecipientResult = {
  /** The name registered with the provider. Never guessed or invented. */
  registeredName: string;
  /** The network the number is on now, from the provider (not from its prefix). */
  network: string;
  phoneE164: string;
};

export type BalanceResult = { accountId: string; available: Pesewas; asOf: string };

export type TransactionRequest = {
  transactionId: string;
  sourceAccountId: string;
  amount: Pesewas;
  recipientPhoneE164: string;
  /** Set for a payment to a bank account. */
  bankAccount?: BankAccountRequest;
  /** Cash-out at an agent (CASH-001): the money goes to the agent, who hands over cash. */
  cashAgent?: { agentCode: string };
  /** Set for a bill, airtime or data payment: who is paid is the biller, not a phone number. */
  biller?: { billerId: string; reference: string };
  /** The user's reference for the payment ("Buy food"), shown in the provider's messages when it has a field for it. */
  note?: string;
};

export type TransactionQuote = {
  quoteId: string;
  transactionId: string;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  expiresAt: string;
  /** How soon the money should arrive, as the provider says (ROUTE-001). Unknown if absent. */
  arrival?: Arrival;
};

/** "instant": seconds; "within_minutes": a bank is involved, so it can take a few minutes. */
export type Arrival = "instant" | "within_minutes";

export type AuthorisationRequest = { transactionId: string; quoteId: string };

export type AuthorisationResult = {
  authorisationId: string;
  status: "awaiting_user_approval";
  /** What to tell the user; for the mock, clearly labelled as a demo. */
  instructions: string;
};

export type TransactionResult = { providerReference: string; status: ProviderStatus };
export type TransactionStatusResult = { providerReference: string; status: ProviderStatus };

export type MandateRequest = {
  sourceAccountId: string;
  maxAmountPerDebit: Pesewas;
  expiresAt: string;
};
export type MandateResult = { mandateId: string; status: "active" };

/** Move money out of an account under a standing approval (an automatic transfer to the user's own account). */
export type MandateDebitRequest = {
  mandateId: string;
  /** Our transaction ID: the provider must never debit twice for the same one. */
  transactionId: string;
  sourceAccountId: string;
  amount: Pesewas;
  /** The fee we expect; the provider refuses if its fee differs. */
  fee: Pesewas;
  /** Where the money goes: the user's account at the destination provider. */
  destination: { providerId: string; accountId: string };
};

export interface FinancialProviderAdapter {
  getCapabilities(): Promise<ProviderCapabilities>;
  linkAccount(request: LinkAccountRequest): Promise<ProviderResult<LinkStarted>>;
  linkStatus(linkId: string): Promise<ProviderResult<LinkStatus>>;
  verifyRecipient(request: RecipientRequest): Promise<ProviderResult<RecipientResult>>;
  /** The account holder's name for a bank account (a "verify_recipient" capability). */
  verifyBankAccount(request: BankAccountRequest): Promise<ProviderResult<BankAccountResult>>;
  getBalance(accountId: string): Promise<ProviderResult<BalanceResult>>;
  quoteTransaction(request: TransactionRequest): Promise<ProviderResult<TransactionQuote>>;
  initiateAuthorisation(request: AuthorisationRequest): Promise<ProviderResult<AuthorisationResult>>;
  /**
   * Must be idempotent per transactionId: a repeat returns the first result and never
   * debits twice (pass transactionId as the provider's idempotency key). A live adapter
   * that can't guarantee this must not be used.
   */
  submitTransaction(
    transactionId: string,
    authorisationReference: string,
  ): Promise<ProviderResult<TransactionResult>>;
  getTransactionStatus(providerReference: string): Promise<ProviderResult<TransactionStatusResult>>;
  createMandate(request: MandateRequest): Promise<ProviderResult<MandateResult>>;
  revokeMandate(mandateId: string): Promise<ProviderResult<void>>;
  /** Idempotent per transactionId, like submitTransaction. */
  debitUnderMandate(request: MandateDebitRequest): Promise<ProviderResult<TransactionResult>>;
}
