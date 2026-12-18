/**
 * MTN MoMo Open API adapter (sandbox first), built from MTN's own documentation and
 * OpenAPI definitions at momodeveloper.mtn.com (Collection, Disbursements, Sandbox
 * User Provisioning). Nothing here is guessed: every path, header and field is in those
 * documents. See docs/MTN-MOMO.md.
 *
 * How a payment works with MTN's business API (there is no person-to-person API for
 * a third party):
 *   1. authorise: Collection "request to pay" asks the sender to approve the amount on
 *      their own phone (MTN's prompt). This app never sees a PIN.
 *   2. submit: once MTN reports the request SUCCESSFUL, Disbursement "transfer" pays the
 *      recipient from the business account.
 *   3. If the transfer FAILS, the collected money is refunded to the sender
 *      (Disbursement "refund" of the request to pay), so a failed payment costs nothing.
 *
 * Every request we create uses an X-Reference-Id derived from our transaction ID, and
 * MTN refuses a reused reference (409 RESOURCE_ALREADY_EXIST). So repeating a step
 * never collects, pays or refunds twice, even across retries.
 *
 * Production note: holding customers' money between steps 1 and 2 is a regulated role
 * (a payment service provider / aggregator licence). That is a business decision the
 * PRD leaves open; the sandbox moves only test money.
 */

import { createHash } from "node:crypto";
import { normalizeGhanaPhone } from "../phone.js";
import { add, pesewas, type Pesewas } from "../money.js";
import type { ProviderStatus } from "../lifecycle.js";
import type {
  AuthorisationRequest,
  AuthorisationResult,
  BalanceResult,
  BankAccountRequest,
  BankAccountResult,
  FinancialProviderAdapter,
  LinkAccountRequest,
  LinkStarted,
  LinkStatus,
  MandateDebitRequest,
  MandateRequest,
  MandateResult,
  ProviderCapabilities,
  ProviderError,
  ProviderResult,
  RecipientRequest,
  RecipientResult,
  TransactionQuote,
  TransactionRequest,
  TransactionResult,
  TransactionStatusResult,
} from "./types.js";

export const MTN_SANDBOX_URL = "https://sandbox.momodeveloper.mtn.com";

/** One MoMo product subscription (Collection or Disbursements each have their own). */
export type MomoProduct = { subscriptionKey: string; apiUser: string; apiKey: string };

export type MtnMomoConfig = {
  baseUrl: string;
  /** "sandbox", or the country's value in production (e.g. "mtnghana"). */
  targetEnvironment: string;
  /** ISO 4217. The sandbox only takes EUR; MTN Ghana takes GHS. */
  currency: string;
  collection: MomoProduct;
  disbursement: MomoProduct;
  providerId?: string;
  providerName?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Longest one HTTP call may take. Default 20 s. */
  timeoutMs?: number;
  /** How long a quote stays valid. Default 10 minutes. */
  quoteTtlMs?: number;
  /** Where payments in progress are kept. Default: memory (a restart forgets them). */
  store?: MomoPaymentStore;
};

type Product = "collection" | "disbursement";
type MomoStatus = "PENDING" | "SUCCESSFUL" | "FAILED";
type Reason = { code?: string; message?: string };
type MomoResponse = { status: number; body: unknown };
/** A payment started with MTN: the quote, both numbers and the three references derived from it. */
export type MomoPayment = {
  transactionId: string;
  quote: TransactionQuote;
  payerMsisdn: string;
  payeeMsisdn: string;
  collectRef: string;
  payoutRef: string;
  refundRef: string;
  /** The user's reference ("Buy food"), in the payer's and payee's messages. */
  note?: string;
};

type Payment = MomoPayment;

/**
 * Where payments in progress are kept. The default is memory (lost on restart);
 * `sqliteMomoPaymentStore` keeps them in the app's database.
 */
export interface MomoPaymentStore {
  save(payment: MomoPayment): void;
  get(transactionId: string): MomoPayment | undefined;
  getByPayout(payoutRef: string): MomoPayment | undefined;
}

export function memoryMomoPaymentStore(): MomoPaymentStore {
  const byTx = new Map<string, MomoPayment>();
  const byPayout = new Map<string, MomoPayment>();
  return {
    save(p) {
      byTx.set(p.transactionId, p);
      byPayout.set(p.payoutRef, p);
    },
    get: (id) => byTx.get(id),
    getByPayout: (ref) => byPayout.get(ref),
  };
}

const ok = <T>(value: T): ProviderResult<T> => ({ ok: true, value });
const fail = <T>(error: ProviderError, message: string): ProviderResult<T> => ({ ok: false, error, message });

/** A UUID v4-shaped ID that is always the same for the same transaction and step (MTN's idempotency key). */
export function referenceFor(transactionId: string, step: "collect" | "payout" | "refund"): string {
  const h = createHash("sha256").update(`${step}:${transactionId}`).digest("hex").split("");
  h[12] = "4";
  h[16] = "89ab"[parseInt(h[16]!, 16) & 3]!;
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

/** Pesewas → MTN's amount string ("5", "5.50"). */
export function toMomoAmount(amount: Pesewas): string {
  const whole = Math.floor(amount / 100);
  const part = amount % 100;
  return part === 0 ? String(whole) : `${whole}.${String(part).padStart(2, "0")}`;
}

/** MTN's amount (string or number) → pesewas, or null if it isn't a plain amount. */
export function fromMomoAmount(value: unknown): Pesewas | null {
  const s = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return pesewas(Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")));
}

/** MTN refuses some characters in messages (e.g. an apostrophe) and more than 160 of them. */
const cleanMessage = (s: string) => s.replace(/[^A-Za-z0-9 .,:\-]/g, "").slice(0, 160);

const reasonOf = (body: unknown): Reason => {
  if (!body || typeof body !== "object") return {};
  const b = body as Record<string, unknown>;
  const r = (b.reason && typeof b.reason === "object" ? b.reason : b) as Record<string, unknown>;
  return {
    ...(typeof r.code === "string" ? { code: r.code } : typeof b.reason === "string" ? { code: b.reason } : {}),
    ...(typeof r.message === "string" ? { message: r.message } : {}),
  };
};

const statusOf = (body: unknown): MomoStatus | null => {
  const s = body && typeof body === "object" ? (body as Record<string, unknown>).status : null;
  return s === "PENDING" || s === "SUCCESSFUL" || s === "FAILED" ? s : null;
};

/** What an MTN error code means for the app. */
function errorFor(code: string | undefined, fallback: ProviderError): ProviderError {
  switch (code) {
    case "PAYER_NOT_FOUND":
      return "account_not_found";
    case "PAYEE_NOT_FOUND":
      return "recipient_not_found";
    case "NOT_ENOUGH_FUNDS":
      return "insufficient_funds";
    case "PAYER_LIMIT_REACHED":
      return "over_limit";
    case "APPROVAL_REJECTED":
    case "PAYMENT_NOT_APPROVED":
    case "EXPIRED":
    case "TRANSACTION_CANCELED":
      return "authorisation_declined";
    case "SERVICE_UNAVAILABLE":
    case "INTERNAL_PROCESSING_ERROR":
      return "provider_unavailable";
    case "NOT_ALLOWED":
    case "NOT_ALLOWED_TARGET_ENVIRONMENT":
    case "INVALID_CALLBACK_URL_HOST":
    case "INVALID_CURRENCY":
    case "PAYEE_NOT_ALLOWED_TO_RECEIVE":
      return "invalid_request";
    default:
      return fallback;
  }
}

export class MtnMomoProvider implements FinancialProviderAdapter {
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;
  private readonly tokens = new Map<Product, { token: string; expiresAt: number }>();
  private readonly quotes = new Map<string, { quote: TransactionQuote; payerMsisdn: string; payeeMsisdn: string; note?: string }>();
  /** Payments started here (memory unless a store is given, e.g. the database). */
  private readonly payments: MomoPaymentStore;
  private readonly inFlight = new Map<string, Promise<ProviderResult<TransactionResult>>>();

  constructor(private readonly config: MtnMomoConfig) {
    this.fetch = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
    this.payments = config.store ?? memoryMomoPaymentStore();
  }

  private get sandbox() {
    return this.config.targetEnvironment === "sandbox";
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      providerId: this.config.providerId ?? (this.sandbox ? "mtn-momo-sandbox" : "mtn-momo-live"),
      providerName: this.config.providerName ?? (this.sandbox ? "MTN MoMo (sandbox)" : "MTN MoMo"),
      kind: "mobile_money",
      capabilities: ["link_account", "verify_recipient", "quote", "authorise", "submit", "status"],
      // Sandbox money isn't real: the app shows the Demo badge.
      demo: this.sandbox,
    };
  }

  // ---- HTTP ----

  private async http(
    product: Product | null,
    method: "GET" | "POST",
    path: string,
    options: { reference?: string; json?: unknown; form?: Record<string, string>; auth?: "basic" | "bearer" | "none"; subscription?: Product } = {},
  ): Promise<MomoResponse | { networkError: string }> {
    const sub = options.subscription ?? product;
    const headers: Record<string, string> = {};
    if (sub) headers["Ocp-Apim-Subscription-Key"] = this.config[sub].subscriptionKey;
    if (product && options.auth !== "none" && options.auth !== "basic") headers["X-Target-Environment"] = this.config.targetEnvironment;
    if (options.reference) headers["X-Reference-Id"] = options.reference;
    if (options.auth === "basic" && product) {
      const { apiUser, apiKey } = this.config[product];
      headers.Authorization = `Basic ${Buffer.from(`${apiUser}:${apiKey}`).toString("base64")}`;
    }
    let body: string | undefined;
    if (options.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.json);
    } else if (options.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(options.form).toString();
    }
    const send = async (): Promise<MomoResponse> => {
      if (product && (options.auth ?? "bearer") === "bearer") headers.Authorization = `Bearer ${await this.token(product)}`;
      const res = await this.fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 20_000),
      });
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
      return { status: res.status, body: parsed };
    };
    try {
      let r = await send();
      // An expired token: get a new one and try once more.
      if (r.status === 401 && product && (options.auth ?? "bearer") === "bearer") {
        this.tokens.delete(product);
        r = await send();
      }
      return r;
    } catch (error) {
      return { networkError: error instanceof Error ? error.message : String(error) };
    }
  }

  /** OAuth access token for a product (client credentials with the API user and key), reused until shortly before it expires. */
  private async token(product: Product): Promise<string> {
    const cached = this.tokens.get(product);
    if (cached && cached.expiresAt > this.now().getTime()) return cached.token;
    const r = await this.http(product, "POST", `/${product}/token/`, { auth: "basic" });
    if ("networkError" in r) throw new Error(r.networkError);
    const b = (r.body ?? {}) as { access_token?: unknown; expires_in?: unknown };
    if (r.status !== 200 || typeof b.access_token !== "string") throw new Error(`MTN refused the ${product} credentials (HTTP ${r.status}).`);
    const seconds = typeof b.expires_in === "number" ? b.expires_in : 3600;
    this.tokens.set(product, { token: b.access_token, expiresAt: this.now().getTime() + Math.max(0, seconds - 60) * 1000 });
    return b.access_token;
  }

  /** A failure we can't classify from the answer: the network, credentials or MTN itself. */
  private unavailable<T>(r: MomoResponse | { networkError: string }, what: string): ProviderResult<T> {
    if ("networkError" in r) return fail("provider_unavailable", `Couldn't reach MTN MoMo to ${what}. Try again shortly.`);
    if (r.status === 401) return fail("provider_unavailable", `MTN MoMo refused our credentials while trying to ${what}.`);
    const reason = reasonOf(r.body);
    const error = r.status === 400 ? "invalid_request" : errorFor(reason.code, "provider_unavailable");
    return fail(error, `MTN MoMo couldn't ${what}${reason.message ? `: ${reason.message}` : ` (HTTP ${r.status})`}.`);
  }

  private msisdnOf(phoneE164: string): string | null {
    return /^\+\d{8,15}$/.test(phoneE164) ? phoneE164.slice(1) : null;
  }

  // ---- Linking ----

  /** The number the user typed, as MTN's MSISDN (country code, no plus). The sandbox also takes MTN's test numbers. */
  private msisdnFromInput(input: string): string | null {
    const ghana = normalizeGhanaPhone(input);
    if (ghana.ok) return ghana.phone.e164.slice(1);
    const digits = input.replace(/[\s\-+()]/g, "");
    return this.sandbox && /^\d{8,15}$/.test(digits) ? digits : null;
  }

  /**
   * MTN has no account-linking API. Linking checks the number is an active MoMo account;
   * ownership is proven on every payment, because MTN asks the account's own phone to
   * approve it. The link is therefore approved at once.
   */
  async linkAccount(request: LinkAccountRequest): Promise<ProviderResult<LinkStarted>> {
    const msisdn = "accountNumber" in request ? this.msisdnFromInput(request.accountNumber) : /^\d{8,15}$/.test(request.accountId) ? request.accountId : null;
    if (!msisdn) return fail("account_not_found", "That doesn't look like a mobile money number.");
    const active = await this.isActive(msisdn);
    if (!active.ok) return active.error === "recipient_not_found" ? fail("account_not_found", "MTN MoMo has no active account for that number.") : active;
    return ok({
      linkId: `mtn:${msisdn}`,
      status: "awaiting_approval",
      instructions: "MTN MoMo will ask this phone to approve every payment you make from it. Never share your PIN with anyone.",
      ownershipOnEachPayment: true,
    });
  }

  async linkStatus(linkId: string): Promise<ProviderResult<LinkStatus>> {
    const m = /^mtn:(\d{8,15})$/.exec(linkId);
    if (!m) return fail("account_not_found", "No such link request.");
    return ok({ linkId, status: "approved", accountId: m[1]!, displayName: this.sandbox ? "MTN MoMo sandbox" : "MTN MoMo" });
  }

  // ---- Recipients ----

  private async isActive(msisdn: string): Promise<ProviderResult<true>> {
    const r = await this.http("collection", "GET", `/collection/v1_0/accountholder/msisdn/${msisdn}/active`);
    if ("networkError" in r) return this.unavailable(r, "check the number");
    const result = r.body && typeof r.body === "object" ? (r.body as { result?: unknown }).result : undefined;
    if (r.status === 200 && result === true) return ok(true);
    const code = reasonOf(r.body).code;
    if ((r.status === 200 && result === false) || r.status === 404 || code === "RESOURCE_NOT_FOUND" || code === "PAYEE_NOT_FOUND" || code === "ACCOUNTHOLDER_NOT_FOUND" || code === "NOT_FOUND") {
      return fail("recipient_not_found", "MTN MoMo has no active account for that number.");
    }
    if (code === "NOT_ACTIVE" || code === "ACCOUNTHOLDER_NOT_ACTIVE") return fail("recipient_not_found", "That MTN MoMo account isn't active.");
    return this.unavailable(r, "check the number");
  }

  async verifyRecipient(request: RecipientRequest): Promise<ProviderResult<RecipientResult>> {
    const msisdn = this.msisdnOf(request.phoneE164);
    if (!msisdn) return fail("invalid_request", "That isn't a full international phone number.");
    const active = await this.isActive(msisdn);
    if (!active.ok) return active;
    const r = await this.http("collection", "GET", `/collection/v1_0/accountholder/msisdn/${msisdn}/basicuserinfo`);
    if ("networkError" in r || r.status !== 200) return this.unavailable(r, "look up the name");
    const b = (r.body ?? {}) as { given_name?: unknown; family_name?: unknown };
    const name = [b.given_name, b.family_name].filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim()).join(" ");
    // Never invent a name: without one from MTN, the user can't check who they're paying.
    if (!name) return fail("recipient_not_found", "MTN MoMo didn't give a registered name for that number, so it can't be paid here.");
    return ok({ registeredName: name, network: "MTN", phoneE164: request.phoneE164 });
  }

  async verifyBankAccount(_request: BankAccountRequest): Promise<ProviderResult<BankAccountResult>> {
    return fail("unsupported_capability", "MTN MoMo can't look up bank accounts here.");
  }

  async getBalance(_accountId: string): Promise<ProviderResult<BalanceResult>> {
    // MTN's balance API is the business account's balance, not the customer's.
    return fail("unsupported_capability", "MTN MoMo doesn't share your balance with this app. Check it in the MoMo app or *170#.");
  }

  // ---- Payments ----

  async quoteTransaction(request: TransactionRequest): Promise<ProviderResult<TransactionQuote>> {
    if (request.bankAccount || request.cashAgent || request.biller) {
      return fail("unsupported_capability", "This MTN MoMo connection can only send to a mobile money number.");
    }
    if (!Number.isInteger(request.amount) || request.amount <= 0) return fail("invalid_request", "The amount must be more than zero.");
    const payeeMsisdn = this.msisdnOf(request.recipientPhoneE164);
    if (!payeeMsisdn) return fail("invalid_request", "That isn't a full international phone number.");
    if (!/^\d{8,15}$/.test(request.sourceAccountId)) return fail("account_not_found", "That isn't an MTN MoMo account connected here.");
    // MTN's API doesn't report a fee. In the sandbox there is none; a production fee comes from
    // the commercial agreement with MTN (an open PRD decision), not from a guess here.
    const fee = pesewas(0);
    const quote: TransactionQuote = {
      quoteId: `mtnq_${referenceFor(request.transactionId, "collect").slice(0, 8)}_${this.now().getTime().toString(36)}`,
      transactionId: request.transactionId,
      amount: request.amount,
      fee,
      total: add(request.amount, fee),
      expiresAt: new Date(this.now().getTime() + (this.config.quoteTtlMs ?? 10 * 60_000)).toISOString(),
      arrival: "instant",
    };
    this.quotes.set(quote.quoteId, { quote, payerMsisdn: request.sourceAccountId, payeeMsisdn, ...(request.note ? { note: request.note } : {}) });
    return ok(quote);
  }

  async initiateAuthorisation(request: AuthorisationRequest): Promise<ProviderResult<AuthorisationResult>> {
    const q = this.quotes.get(request.quoteId);
    if (!q || q.quote.transactionId !== request.transactionId) return fail("quote_not_found", "That quote isn't known. Get a new fee quote.");
    if (Date.parse(q.quote.expiresAt) <= this.now().getTime()) return fail("quote_expired", "The quote has expired. Get a new one.");
    const payment: Payment = {
      transactionId: request.transactionId,
      quote: q.quote,
      payerMsisdn: q.payerMsisdn,
      payeeMsisdn: q.payeeMsisdn,
      collectRef: referenceFor(request.transactionId, "collect"),
      payoutRef: referenceFor(request.transactionId, "payout"),
      refundRef: referenceFor(request.transactionId, "refund"),
      ...(q.note ? { note: q.note } : {}),
    };
    const r = await this.http("collection", "POST", "/collection/v1_0/requesttopay", {
      reference: payment.collectRef,
      json: {
        amount: toMomoAmount(q.quote.total),
        currency: this.config.currency,
        externalId: request.transactionId.slice(0, 64),
        payer: { partyIdType: "MSISDN", partyId: q.payerMsisdn },
        payerMessage: cleanMessage(`${q.note ? `${q.note}: ` : ""}Send ${toMomoAmount(q.quote.amount)} to ${q.payeeMsisdn}`),
        payeeNote: cleanMessage(`Payment ${request.transactionId}`),
      },
    });
    // 409: this transaction's request was already made (a retry). It is the same one.
    if ("networkError" in r || (r.status !== 202 && r.status !== 409)) return this.unavailable(r, "start the approval");
    this.payments.save(payment);
    return ok({
      authorisationId: payment.collectRef,
      status: "awaiting_user_approval",
      instructions: "Check your phone: MTN MoMo will ask you to approve this payment on its own prompt. Never share your PIN with anyone, including this app.",
    });
  }

  submitTransaction(transactionId: string, authorisationReference: string): Promise<ProviderResult<TransactionResult>> {
    // Simultaneous sends of one payment share one attempt (MTN's reference check is the backstop).
    const running = this.inFlight.get(transactionId);
    if (running) return running;
    const attempt = this.submitOnce(transactionId, authorisationReference).finally(() => this.inFlight.delete(transactionId));
    this.inFlight.set(transactionId, attempt);
    return attempt;
  }

  private async submitOnce(transactionId: string, authorisationReference: string): Promise<ProviderResult<TransactionResult>> {
    const payment = this.payments.get(transactionId);
    if (!payment || payment.collectRef !== authorisationReference) {
      return fail("authorisation_not_found", "That approval isn't known here. If the server restarted, check the payment in MTN's records before trying again.");
    }

    // 1. Did the sender approve (and MTN collect) the money?
    const collected = await this.http("collection", "GET", `/collection/v1_0/requesttopay/${payment.collectRef}`);
    if ("networkError" in collected) return this.unavailable(collected, "check the approval");
    if (collected.status === 404) return fail("authorisation_not_found", "MTN MoMo has no record of that approval.");
    if (collected.status !== 200) return this.unavailable(collected, "check the approval");
    const status = statusOf(collected.body);
    if (status === "PENDING") return fail("authorisation_not_approved", "Waiting for you to approve on the MTN MoMo prompt.");
    if (status === "FAILED") {
      const reason = reasonOf(collected.body);
      const error = errorFor(reason.code, "authorisation_declined");
      return fail(error === "provider_unavailable" ? "authorisation_declined" : error, `MTN MoMo didn't take the money${reason.code ? ` (${reason.code})` : ""}, so nothing was sent.`);
    }
    if (status !== "SUCCESSFUL") return this.unavailable(collected, "check the approval");
    const got = fromMomoAmount((collected.body as { amount?: unknown }).amount);
    if (got !== null && got !== payment.quote.total) {
      // Never pay out an amount that doesn't match what the sender approved.
      return fail("invalid_request", "MTN MoMo collected a different amount from the one quoted. Nothing was sent; contact support.");
    }

    // 2. Pay the recipient. A repeat (409) is the same transfer.
    const sent = await this.http("disbursement", "POST", "/disbursement/v1_0/transfer", {
      reference: payment.payoutRef,
      json: {
        amount: toMomoAmount(payment.quote.amount),
        currency: this.config.currency,
        externalId: transactionId.slice(0, 64),
        payee: { partyIdType: "MSISDN", partyId: payment.payeeMsisdn },
        payerMessage: cleanMessage(`Payment ${transactionId}`),
        payeeNote: cleanMessage(`${payment.note ? `${payment.note}: ` : ""}From ${payment.payerMsisdn}`),
      },
    });
    if ("networkError" in sent) {
      // We don't know whether MTN took it. Report it as unknown under its reference; a status check settles it.
      return ok({ providerReference: payment.payoutRef, status: "unknown" });
    }
    if (sent.status !== 202 && sent.status !== 409) {
      // MTN refused the transfer outright: nothing was paid out, so give the sender's money back.
      await this.refund(payment);
      return ok({ providerReference: payment.payoutRef, status: "failed" });
    }
    const now = await this.getTransactionStatus(payment.payoutRef);
    return ok({ providerReference: payment.payoutRef, status: now.ok ? now.value.status : "processing" });
  }

  async getTransactionStatus(providerReference: string): Promise<ProviderResult<TransactionStatusResult>> {
    if (!/^[0-9a-f-]{36}$/i.test(providerReference)) return fail("transaction_not_found", "No payment with that reference.");
    const r = await this.http("disbursement", "GET", `/disbursement/v1_0/transfer/${providerReference}`);
    if ("networkError" in r) return this.unavailable(r, "check the payment");
    if (r.status === 404 || (r.status !== 200 && reasonOf(r.body).code === "RESOURCE_NOT_FOUND")) {
      return fail("transaction_not_found", "MTN MoMo has no payment with that reference.");
    }
    if (r.status !== 200) return this.unavailable(r, "check the payment");
    const s = statusOf(r.body);
    const status: ProviderStatus = s === "SUCCESSFUL" ? "successful" : s === "FAILED" ? "failed" : s === "PENDING" ? "pending" : "unknown";
    if (status === "failed") {
      const payment = this.payments.getByPayout(providerReference);
      if (payment) await this.refund(payment);
    }
    return ok({ providerReference, status });
  }

  /** Give the sender back what was collected for a payment that didn't go out. Safe to repeat (same reference). */
  private async refund(payment: Payment): Promise<void> {
    await this.http("disbursement", "POST", "/disbursement/v1_0/refund", {
      reference: payment.refundRef,
      json: {
        amount: toMomoAmount(payment.quote.total),
        currency: this.config.currency,
        externalId: payment.transactionId.slice(0, 64),
        payerMessage: cleanMessage(`Refund ${payment.transactionId}`),
        payeeNote: cleanMessage("Payment could not be completed"),
        referenceIdToRefund: payment.collectRef,
      },
    });
  }

  /** The state of an approval request at MTN (for the sandbox contract driver and support): null if unknown. */
  async approvalStatus(authorisationId: string): Promise<MomoStatus | null> {
    const r = await this.http("collection", "GET", `/collection/v1_0/requesttopay/${authorisationId}`);
    return "networkError" in r || r.status !== 200 ? null : statusOf(r.body);
  }

  /** The refund's state for a payment, for support and tests: null if none was made. */
  async refundStatus(transactionId: string): Promise<MomoStatus | null> {
    const r = await this.http("disbursement", "GET", `/disbursement/v1_0/refund/${referenceFor(transactionId, "refund")}`);
    return "networkError" in r || r.status !== 200 ? null : statusOf(r.body);
  }

  // ---- Not offered ----

  async createMandate(_request: MandateRequest): Promise<ProviderResult<MandateResult>> {
    return fail("unsupported_capability", "Standing approvals aren't set up for MTN MoMo here yet.");
  }
  async revokeMandate(_mandateId: string): Promise<ProviderResult<void>> {
    return fail("unsupported_capability", "Standing approvals aren't set up for MTN MoMo here yet.");
  }
  async debitUnderMandate(_request: MandateDebitRequest): Promise<ProviderResult<TransactionResult>> {
    return fail("unsupported_capability", "Standing approvals aren't set up for MTN MoMo here yet.");
  }
}

/** Sandbox only: create an API user and key with the Sandbox User Provisioning API (MTN's documented flow). */
export async function provisionSandboxUser(
  subscriptionKey: string,
  options: { baseUrl?: string; callbackHost?: string; fetch?: typeof fetch; newUuid?: () => string } = {},
): Promise<{ apiUser: string; apiKey: string }> {
  const f = options.fetch ?? fetch;
  const base = options.baseUrl ?? MTN_SANDBOX_URL;
  const apiUser = (options.newUuid ?? (() => crypto.randomUUID()))();
  const created = await f(`${base}/v1_0/apiuser`, {
    method: "POST",
    headers: { "X-Reference-Id": apiUser, "Ocp-Apim-Subscription-Key": subscriptionKey, "Content-Type": "application/json" },
    body: JSON.stringify({ providerCallbackHost: options.callbackHost ?? "localhost" }),
  });
  if (created.status !== 201) throw new Error(`MTN didn't create the sandbox API user (HTTP ${created.status}). Check the subscription key.`);
  const keyed = await f(`${base}/v1_0/apiuser/${apiUser}/apikey`, { method: "POST", headers: { "Ocp-Apim-Subscription-Key": subscriptionKey } });
  const body = (await keyed.json().catch(() => ({}))) as { apiKey?: unknown };
  if (keyed.status !== 201 || typeof body.apiKey !== "string") throw new Error(`MTN didn't create the sandbox API key (HTTP ${keyed.status}).`);
  return { apiUser, apiKey: body.apiKey };
}

/**
 * The adapter from environment variables, or null if MTN MoMo isn't configured:
 * MOMO_COLLECTION_KEY and MOMO_DISBURSEMENT_KEY (subscription keys), and for each product
 * its API user and key (MOMO_COLLECTION_USER, MOMO_COLLECTION_API_KEY, and the same for
 * DISBURSEMENT). Optional: MOMO_TARGET_ENV (default sandbox), MOMO_BASE_URL, MOMO_CURRENCY.
 */
export function momoConfigFromEnv(env: Record<string, string | undefined>): MtnMomoConfig | null {
  const product = (p: "COLLECTION" | "DISBURSEMENT"): MomoProduct | null => {
    const subscriptionKey = env[`MOMO_${p}_KEY`];
    const apiUser = env[`MOMO_${p}_USER`];
    const apiKey = env[`MOMO_${p}_API_KEY`];
    return subscriptionKey && apiUser && apiKey ? { subscriptionKey, apiUser, apiKey } : null;
  };
  const collection = product("COLLECTION");
  const disbursement = product("DISBURSEMENT");
  if (!collection || !disbursement) return null;
  const targetEnvironment = env.MOMO_TARGET_ENV || "sandbox";
  const sandbox = targetEnvironment === "sandbox";
  const currency = env.MOMO_CURRENCY || (sandbox ? "EUR" : "");
  if (!currency) throw new Error("Set MOMO_CURRENCY (e.g. GHS) for a production MTN MoMo environment.");
  if (sandbox && currency !== "EUR") throw new Error("MTN's sandbox only accepts EUR.");
  const baseUrl = env.MOMO_BASE_URL || (sandbox ? MTN_SANDBOX_URL : "");
  if (!baseUrl) throw new Error("Set MOMO_BASE_URL for a production MTN MoMo environment.");
  return { baseUrl, targetEnvironment, currency, collection, disbursement };
}
