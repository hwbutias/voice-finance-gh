/**
 * OPEN_BANKING_FUTURE_ADAPTER: the shape a certified Open Banking bank will plug into, so the bank
 * router doesn't change when one exists. No bank is connected and nothing here calls a bank: the
 * only implementation refuses everything. A real one needs the bank's sandbox, its certificates
 * (mutual TLS) and its documentation, and the lawyer's view of the Bank of Ghana's rules.
 */
import type { BankPaymentIntent, OpenBankingConsent, OpenBankingScope } from "../types.js";

/** OAuth 2.0 with mutual TLS: the bank's endpoints and our client certificate (kept on the server). */
export type OAuth2MtlsClient = {
  bankCode: string;
  authorizationUrl: string;
  tokenUrl: string;
  apiBaseUrl: string;
  clientId: string;
  /** Names of server secrets, never the values. */
  certificateSecretName: string;
  privateKeySecretName: string;
  redirectUri: string;
};

export type ConsentRequest = { bankCode: string; scopes: OpenBankingScope[]; expiresAtIso: string; customerRef: string };
export type ConsentStart = { consentId: string; redirectUrl: string };

export type AccountInfoResponse = {
  accounts: { accountId: string; maskedNumber: string; currency: "GHS"; balanceGhs: number | null; asOfIso: string }[];
};

export type PaymentInitiationRequest = {
  consentId: string;
  /** Our ID for this attempt: never debited twice. */
  idempotencyKey: string;
  intent: BankPaymentIntent;
};
export type PaymentInitiationResult = { paymentId: string; status: "PENDING_CUSTOMER_APPROVAL" | "ACCEPTED" | "REJECTED" };

export interface OpenBankingAdapter {
  readonly enabled: boolean;
  startConsent(request: ConsentRequest): Promise<ConsentStart>;
  completeConsent(consentId: string, authorizationCode: string): Promise<OpenBankingConsent>;
  revokeConsent(consentId: string): Promise<OpenBankingConsent>;
  accountInfo(consent: OpenBankingConsent): Promise<AccountInfoResponse>;
  initiatePayment(consent: OpenBankingConsent, request: PaymentInitiationRequest): Promise<PaymentInitiationResult>;
}

export class OpenBankingNotAvailableError extends Error {
  constructor() {
    super("Open Banking isn't available yet: no bank is connected.");
    this.name = "OpenBankingNotAvailableError";
  }
}

/** The only implementation today: off, and refuses every call. */
export class DisabledOpenBankingAdapter implements OpenBankingAdapter {
  readonly enabled = false;
  startConsent(): Promise<ConsentStart> {
    return Promise.reject(new OpenBankingNotAvailableError());
  }
  completeConsent(): Promise<OpenBankingConsent> {
    return Promise.reject(new OpenBankingNotAvailableError());
  }
  revokeConsent(): Promise<OpenBankingConsent> {
    return Promise.reject(new OpenBankingNotAvailableError());
  }
  accountInfo(): Promise<AccountInfoResponse> {
    return Promise.reject(new OpenBankingNotAvailableError());
  }
  initiatePayment(): Promise<PaymentInitiationResult> {
    return Promise.reject(new OpenBankingNotAvailableError());
  }
}
