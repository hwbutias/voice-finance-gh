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
  | "mandate_not_found";

export type ProviderResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ProviderError; message: string };

export type LinkAccountRequest = { accountId: string };
export type LinkResult = { accountId: string; displayName: string; status: "linked" };

export type RecipientRequest = { phoneE164: string };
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
};

export type TransactionQuote = {
  quoteId: string;
  transactionId: string;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  expiresAt: string;
};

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

export interface FinancialProviderAdapter {
  getCapabilities(): Promise<ProviderCapabilities>;
  linkAccount(request: LinkAccountRequest): Promise<ProviderResult<LinkResult>>;
  verifyRecipient(request: RecipientRequest): Promise<ProviderResult<RecipientResult>>;
  getBalance(accountId: string): Promise<ProviderResult<BalanceResult>>;
  quoteTransaction(request: TransactionRequest): Promise<ProviderResult<TransactionQuote>>;
  initiateAuthorisation(request: AuthorisationRequest): Promise<ProviderResult<AuthorisationResult>>;
  submitTransaction(
    transactionId: string,
    authorisationReference: string,
  ): Promise<ProviderResult<TransactionResult>>;
  getTransactionStatus(providerReference: string): Promise<ProviderResult<TransactionStatusResult>>;
  createMandate(request: MandateRequest): Promise<ProviderResult<MandateResult>>;
  revokeMandate(mandateId: string): Promise<ProviderResult<void>>;
}
