/**
 * Hubtel adapter (decision 2), built only from Hubtel's documentation as given in
 * docs/hubtel/ (the documentation companion): every host, path, field, code and status value
 * here is in it. See docs/HUBTEL.md.
 *
 * How a payment works (decided 18 Dec 2026: collect, then pay out):
 *   1. authorise: "Direct Receive Money" asks the sender to approve the total (amount + agreed
 *      fee) on their own phone; the money goes to our Hubtel collection account. "0001" only
 *      means "accepted, waiting". This app never sees a PIN.
 *   2. submit: the collection status check must say "Paid" for exactly that total. Only then
 *      does "Direct Send Money" pay the recipient from our disbursement account.
 *   3. If the payout is refused, or its result is unclear, the payment is flagged for the team
 *      (needs_review) and reported as "unknown", never as "failed": the app says "no money
 *      moved" for a failure, and here the sender's money has moved. The companion says not to
 *      promise an automatic refund until Hubtel and the lawyer confirm one, so the team returns
 *      or completes it by hand.
 *
 * Never sent twice: each step has its own ClientReference derived from our transaction ID and
 * stored before the call. On a timeout or server error, the step's status is checked; the
 * request is never resent automatically.
 *
 * Callbacks aren't signed (Hubtel: no production signature in v1). They are stored and used
 * only as a nudge; decisions come from Hubtel's status checks.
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

/** Production hosts from the companion. */
export const HUBTEL_HOSTS = {
  receive: "https://rmp.hubtel.com",
  send: "https://smp.hubtel.com",
  collectionStatus: "https://api-txnstatus.hubtel.com",
  payoutStatus: "https://smrsc.hubtel.com",
  verify: "https://rnv.hubtel.com",
  sms: "https://sms.hubtel.com",
} as const;

/** Hubtel's documented callback source address for Receive Money and Send Money. */
export const HUBTEL_CALLBACK_IPS: readonly string[] = ["18.202.122.131"];

/** The networks Hubtel's documentation names, and what the app calls them. */
export const HUBTEL_CHANNELS = [
  { channel: "mtn-gh", network: "MTN", name: "MTN MoMo" },
  { channel: "vodafone-gh", network: "Telecel", name: "Telecel Cash" },
  { channel: "tigo-gh", network: "AT", name: "AT Money" },
] as const;
export type HubtelChannel = (typeof HUBTEL_CHANNELS)[number]["channel"];

export type HubtelConfig = {
  apiId: string;
  apiKey: string;
  collectionAccount: string;
  disbursementAccount: string;
  /** Our https address; Hubtel posts results to {publicUrl}/api/hubtel/callback/{receive|send}. */
  publicUrl: string;
  /** The fee from the agreement with Hubtel (never guessed). */
  fee(amount: Pesewas): Pesewas;
  hosts?: Partial<Record<keyof typeof HUBTEL_HOSTS, string>>;
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  quoteTtlMs?: number;
  store?: HubtelPaymentStore;
};

/** One line of `checkConnection`. */
export type HubtelCheck = { what: "collection account" | "disbursement account"; ok: boolean; detail: string };

/** A payment started with Hubtel. */
export type HubtelPayment = {
  transactionId: string;
  quote: TransactionQuote;
  payerMsisdn: string;
  payerChannel: HubtelChannel;
  payeeMsisdn: string;
  payeeChannel: HubtelChannel;
  /** The registered name Hubtel gave for the recipient (Send Money's RecipientName). */
  payeeName: string;
  collectRef: string;
  payoutRef: string;
  /** Set once Send Money has been called (so it is never called again). */
  payoutRequested?: boolean;
  /** The user's reference ("Buy food"), in Hubtel's Description. */
  note?: string;
};

export interface HubtelPaymentStore {
  save(payment: HubtelPayment): void;
  get(transactionId: string): HubtelPayment | undefined;
  getByRef(ref: string): HubtelPayment | undefined;
  /** Flag a payment for the team: the sender's money moved but the payout didn't complete. */
  flag(transactionId: string, reason: string): void;
  flagged(transactionId: string): string | null;
  /** True if Hubtel's callback (from its address) reported this collection failed (2001). */
  receiveFailed(collectRef: string): boolean;
}

export function memoryHubtelPaymentStore(): HubtelPaymentStore {
  const byTx = new Map<string, HubtelPayment>();
  const flags = new Map<string, string>();
  return {
    save: (p) => void byTx.set(p.transactionId, { ...p }),
    get: (id) => {
      const p = byTx.get(id);
      return p ? { ...p } : undefined;
    },
    getByRef: (ref) => [...byTx.values()].find((p) => p.collectRef === ref || p.payoutRef === ref),
    flag: (id, reason) => void (flags.has(id) || flags.set(id, reason)),
    flagged: (id) => flags.get(id) ?? null,
    receiveFailed: () => false,
  };
}

const ok = <T>(value: T): ProviderResult<T> => ({ ok: true, value });
const fail = <T>(error: ProviderError, message: string): ProviderResult<T> => ({ ok: false, error, message });

/** Our ClientReference for a step: the same for the same transaction, at most 36 characters, alphanumeric. */
export function hubtelReference(transactionId: string, step: "collect" | "payout"): string {
  const hash = createHash("sha256").update(`${step}:${transactionId}`).digest("hex").slice(0, 32);
  return `${step === "collect" ? "vfc" : "vfp"}${hash}`;
}

/** Pesewas → Hubtel's amount (a number with up to two decimals). */
export const toHubtelAmount = (amount: Pesewas): number => Math.round(amount) / 100;

/** Hubtel's amount (number or string) → pesewas, or null if it isn't a plain amount. */
export function fromHubtelAmount(value: unknown): Pesewas | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  const p = Math.round(n * 100);
  return Math.abs(p - n * 100) > 1e-6 ? null : pesewas(p);
}

type Reply = { status: number; body: Record<string, unknown> | null };
type Http = Reply | { networkError: string };

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Receive/Send use "ResponseCode"/"Data"; the status checks and name check use "responseCode"/"data". */
const codeOf = (body: Record<string, unknown> | null): string | null => {
  const c = body?.ResponseCode ?? body?.responseCode;
  return typeof c === "string" ? c : typeof c === "number" ? String(c).padStart(4, "0") : null;
};
const dataOf = (body: Record<string, unknown> | null) => rec(body?.Data ?? body?.data);
const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** What a Hubtel response code means for the app (the companion's code list). */
function errorForCode(code: string | null): ProviderError {
  switch (code) {
    case "2001":
      return "authorisation_declined";
    case "3050":
      return "account_not_found";
    case "4000":
      return "invalid_request";
    case "4075":
      return "insufficient_funds";
    default:
      return "provider_unavailable";
  }
}

export class HubtelProvider implements FinancialProviderAdapter {
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;
  private readonly store: HubtelPaymentStore;
  private readonly quotes = new Map<string, Omit<HubtelPayment, "collectRef" | "payoutRef">>();
  private readonly names = new Map<string, { name: string; channel: HubtelChannel }>();
  private readonly inFlight = new Map<string, Promise<ProviderResult<TransactionResult>>>();

  constructor(private readonly config: HubtelConfig) {
    this.fetch = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
    this.store = config.store ?? memoryHubtelPaymentStore();
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      providerId: "hubtel",
      providerName: "Mobile Money",
      kind: "mobile_money",
      capabilities: ["link_account", "verify_recipient", "quote", "authorise", "submit", "status"],
      demo: false,
      simulatedPrompt: false,
    };
  }

  /** The collection's state at Hubtel for a payment started here (read-only; for the daily review). */
  async collectionState(transactionId: string): Promise<"Paid" | "Unpaid" | "Refunded" | "not_found" | null> {
    const payment = this.store.get(transactionId);
    if (!payment) return null;
    const c = await this.collectionStatus(payment);
    return "notFound" in c ? "not_found" : "unclear" in c ? null : c.status;
  }

  /**
   * A read-only check of the connection, for `npm run hubtel:check` (docs/GO-LIVE.md): looks up a
   * reference that was never used, once with the collection status check and once with the payout
   * status check (Hubtel's documented status lookups). Nothing is collected, sent or charged. 401
   * means the keys are wrong; 403 that this server isn't on Hubtel's allow-list yet; an answer
   * about the unknown reference means the keys and allow-list work for that account.
   */
  async checkConnection(): Promise<HubtelCheck[]> {
    const ref = `vfx${createHash("sha256").update(`check:${this.now().toISOString()}`).digest("hex").slice(0, 32)}`;
    const checks: Array<{ what: HubtelCheck["what"]; url: string }> = [
      { what: "collection account", url: `${this.host("collectionStatus")}/transactions/${encodeURIComponent(this.config.collectionAccount)}/status?clientReference=${ref}` },
      { what: "disbursement account", url: `${this.host("payoutStatus")}/api/merchants/${encodeURIComponent(this.config.disbursementAccount)}/transactions/status?clientReference=${ref}` },
    ];
    const out: HubtelCheck[] = [];
    for (const c of checks) {
      const r = await this.http("GET", c.url);
      if ("networkError" in r) out.push({ what: c.what, ok: false, detail: `Couldn't reach Hubtel: ${r.networkError}` });
      else if (r.status === 401) out.push({ what: c.what, ok: false, detail: "Hubtel refused the API ID and key (HTTP 401). Check HUBTEL_API_ID and HUBTEL_API_KEY." });
      else if (r.status === 403) out.push({ what: c.what, ok: false, detail: "Hubtel refused this server (HTTP 403): usually its IP address isn't on Hubtel's allow-list yet. Hubtel turns away servers that aren't allow-listed before it looks at the keys, so once it is, check the keys too." });
      else if ((r.status === 200 || r.status === 404) && r.body) out.push({ what: c.what, ok: true, detail: `Hubtel answered about the unused reference (HTTP ${r.status}): keys and allow-list work.` });
      else {
        const message = text(r.body?.Message ?? r.body?.message) ?? text(dataOf(r.body).Description);
        out.push({ what: c.what, ok: false, detail: `Unexpected answer (HTTP ${r.status}${message ? `: ${message}` : ""}). Check the account number with Hubtel.` });
      }
    }
    return out;
  }

  /** Whether a payment needs the team (and why), for support and the app. */
  needsReview(transactionId: string): string | null {
    return this.store.flagged(transactionId);
  }

  // ---- HTTP ----

  private host(name: keyof typeof HUBTEL_HOSTS) {
    return (this.config.hosts?.[name] ?? HUBTEL_HOSTS[name]).replace(/\/$/, "");
  }

  private async http(method: "GET" | "POST", url: string, json?: unknown): Promise<Http> {
    const headers: Record<string, string> = {
      Authorization: `Basic ${Buffer.from(`${this.config.apiId}:${this.config.apiKey}`).toString("base64")}`,
      Accept: "application/json",
    };
    if (json !== undefined) headers["Content-Type"] = "application/json";
    try {
      const res = await this.fetch(url, {
        method,
        headers,
        ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000),
      });
      const raw = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = raw ? rec(JSON.parse(raw)) : null;
      } catch {
        body = null;
      }
      return { status: res.status, body };
    } catch (error) {
      return { networkError: error instanceof Error ? error.message : String(error) };
    }
  }

  /** A failure we can't act on: the network, our credentials or allow-listing, or Hubtel itself. */
  private unavailable<T>(r: Http, what: string): ProviderResult<T> {
    if ("networkError" in r) return fail("provider_unavailable", `Couldn't reach Hubtel to ${what}. Try again shortly.`);
    if (r.status === 401) return fail("provider_unavailable", `Hubtel refused our credentials while trying to ${what}.`);
    if (r.status === 403) return fail("provider_unavailable", `Hubtel refused the request to ${what} (this server may not be on its allow-list yet).`);
    const code = codeOf(r.body);
    const message = text(r.body?.Message ?? r.body?.message) ?? text(dataOf(r.body).Description);
    return fail(r.status === 400 ? "invalid_request" : errorForCode(code), `Hubtel couldn't ${what}${message ? `: ${message}` : code ? ` (code ${code})` : ` (HTTP ${r.status})`}.`);
  }

  private static msisdn(input: string): string | null {
    const ghana = normalizeGhanaPhone(input);
    return ghana.ok ? ghana.phone.e164.slice(1) : null;
  }

  // ---- Name check (Mobile Money wallet verification) ----

  /**
   * Hubtel's check takes the network, and this app never guesses a network from a number's
   * prefix (numbers move between networks). So each network is asked in turn; the one where
   * the wallet is registered and active answers with the name.
   */
  private async walletName(msisdn: string): Promise<ProviderResult<{ name: string; channel: HubtelChannel }>> {
    const known = this.names.get(msisdn);
    if (known) return ok(known);
    let lastFailure: ProviderResult<{ name: string; channel: HubtelChannel }> | null = null;
    for (const { channel } of HUBTEL_CHANNELS) {
      const url = `${this.host("verify")}/v2/merchantaccount/merchants/${encodeURIComponent(this.config.collectionAccount)}/mobilemoney/verify?channel=${channel}&customerMsisdn=${msisdn}`;
      const r = await this.http("GET", url);
      if ("networkError" in r || r.status >= 500 || r.status === 401 || r.status === 403) {
        lastFailure = this.unavailable(r, "look up the name");
        continue;
      }
      const data = dataOf(r.body);
      const name = text(data.name);
      if (r.status === 200 && codeOf(r.body) === "0000" && data.isRegistered === true && name && (data.status === undefined || String(data.status).toLowerCase() === "active")) {
        const found = { name, channel };
        this.names.set(msisdn, found);
        return ok(found);
      }
    }
    // Never invent a name: without one from Hubtel, the user can't check who they're paying.
    return lastFailure ?? fail("recipient_not_found", "That number isn't an active mobile money wallet on MTN, Telecel or AT.");
  }

  // ---- Linking ----

  /**
   * Hubtel has no account-linking: linking checks the number is an active wallet (and on which
   * network). Ownership is proven on every payment, because the network asks that phone to
   * approve it. The link is approved at once.
   */
  async linkAccount(request: LinkAccountRequest): Promise<ProviderResult<LinkStarted>> {
    const typed = "accountNumber" in request ? request.accountNumber : request.accountId.split(":")[1] ?? "";
    const msisdn = HubtelProvider.msisdn(typed);
    if (!msisdn) return fail("account_not_found", "That doesn't look like a Ghana mobile money number.");
    const wallet = await this.walletName(msisdn);
    if (!wallet.ok) return wallet.error === "recipient_not_found" ? fail("account_not_found", wallet.message) : wallet;
    return ok({
      linkId: `hubtel:${wallet.value.channel}:${msisdn}`,
      status: "awaiting_approval",
      instructions: "Your network will ask this phone to approve every payment you make from it. Never share your PIN with anyone.",
      ownershipOnEachPayment: true,
    });
  }

  async linkStatus(linkId: string): Promise<ProviderResult<LinkStatus>> {
    const m = /^hubtel:([a-z-]+):(\d{12})$/.exec(linkId);
    const channel = HUBTEL_CHANNELS.find((c) => c.channel === m?.[1]);
    if (!m || !channel) return fail("account_not_found", "No such link request.");
    return ok({ linkId, status: "approved", accountId: `${channel.channel}:${m[2]}`, displayName: channel.name });
  }

  private static account(accountId: string): { channel: HubtelChannel; msisdn: string } | null {
    const m = /^([a-z-]+):(\d{12})$/.exec(accountId);
    const channel = HUBTEL_CHANNELS.find((c) => c.channel === m?.[1]);
    return m && channel ? { channel: channel.channel, msisdn: m[2]! } : null;
  }

  // ---- Recipients ----

  async verifyRecipient(request: RecipientRequest): Promise<ProviderResult<RecipientResult>> {
    const msisdn = HubtelProvider.msisdn(request.phoneE164);
    if (!msisdn) return fail("invalid_request", "That isn't a Ghana mobile number.");
    const wallet = await this.walletName(msisdn);
    if (!wallet.ok) return wallet;
    const network = HUBTEL_CHANNELS.find((c) => c.channel === wallet.value.channel)!.network;
    return ok({ registeredName: wallet.value.name, network, phoneE164: `+${msisdn}` });
  }

  async verifyBankAccount(_request: BankAccountRequest): Promise<ProviderResult<BankAccountResult>> {
    return fail("unsupported_capability", "Bank accounts can't be paid through this connection yet.");
  }

  async getBalance(_accountId: string): Promise<ProviderResult<BalanceResult>> {
    // Hubtel's APIs are the business's accounts; they don't share a customer's wallet balance.
    return fail("unsupported_capability", "Your network doesn't share your wallet balance with this app. Check it on your phone's mobile money menu.");
  }

  // ---- Payments ----

  async quoteTransaction(request: TransactionRequest): Promise<ProviderResult<TransactionQuote>> {
    if (request.bankAccount || request.cashAgent || request.biller) {
      return fail("unsupported_capability", "This connection can only send to a mobile money number.");
    }
    if (!Number.isInteger(request.amount) || request.amount <= 0) return fail("invalid_request", "The amount must be more than zero.");
    const source = HubtelProvider.account(request.sourceAccountId);
    if (!source) return fail("account_not_found", "That isn't a mobile money account connected here.");
    const payeeMsisdn = HubtelProvider.msisdn(request.recipientPhoneE164);
    if (!payeeMsisdn) return fail("invalid_request", "That isn't a Ghana mobile number.");
    const payee = await this.walletName(payeeMsisdn);
    if (!payee.ok) return payee;
    const fee = this.config.fee(request.amount);
    if (!Number.isInteger(fee) || fee < 0) return fail("provider_unavailable", "No agreed fee for this amount.");
    const quote: TransactionQuote = {
      quoteId: `hbq_${hubtelReference(request.transactionId, "collect").slice(3, 11)}_${this.now().getTime().toString(36)}`,
      transactionId: request.transactionId,
      amount: request.amount,
      fee,
      total: add(request.amount, fee),
      expiresAt: new Date(this.now().getTime() + (this.config.quoteTtlMs ?? 10 * 60_000)).toISOString(),
      arrival: "instant",
    };
    this.quotes.set(quote.quoteId, {
      transactionId: request.transactionId,
      quote,
      payerMsisdn: source.msisdn,
      payerChannel: source.channel,
      payeeMsisdn,
      payeeChannel: payee.value.channel,
      payeeName: payee.value.name,
      ...(request.note ? { note: request.note } : {}),
    });
    return ok(quote);
  }

  private callbackUrl(kind: "receive" | "send") {
    return `${this.config.publicUrl.replace(/\/$/, "")}/api/hubtel/callback/${kind}`;
  }

  async initiateAuthorisation(request: AuthorisationRequest): Promise<ProviderResult<AuthorisationResult>> {
    const existing = this.store.get(request.transactionId);
    if (existing) {
      const flag = this.store.flagged(existing.transactionId);
      if (flag?.startsWith("amount_mismatch")) return fail("fee_changed", "Hubtel's prompt asks for a different amount from the one shown here. Decline it on your phone; nothing will be sent.");
      // Already asked: the same prompt, never a second one.
      return ok({ authorisationId: existing.collectRef, status: "awaiting_user_approval", instructions: this.approveText(existing) });
    }
    const q = this.quotes.get(request.quoteId);
    if (!q || q.transactionId !== request.transactionId) return fail("quote_not_found", "That quote isn't known. Get a new fee quote.");
    if (Date.parse(q.quote.expiresAt) <= this.now().getTime()) return fail("quote_expired", "The quote has expired. Get a new one.");
    const payment: HubtelPayment = { ...q, collectRef: hubtelReference(request.transactionId, "collect"), payoutRef: hubtelReference(request.transactionId, "payout") };
    // Stored before the call: if the answer is lost, the status check can still find it.
    this.store.save(payment);
    const r = await this.http("POST", `${this.host("receive")}/merchantaccount/merchants/${encodeURIComponent(this.config.collectionAccount)}/receive/mobilemoney`, {
      CustomerMsisdn: payment.payerMsisdn,
      Channel: payment.payerChannel,
      Amount: toHubtelAmount(payment.quote.total),
      PrimaryCallbackUrl: this.callbackUrl("receive"),
      Description: `${payment.note ? `${payment.note}: ` : ""}Payment to ${payment.payeeName}`.slice(0, 100),
      ClientReference: payment.collectRef,
    });
    const code = "networkError" in r ? null : codeOf(r.body);
    // No clear answer (network, timeout, server error): the prompt may have gone. Wait; the status check settles it.
    if ("networkError" in r || r.status >= 500) {
      return ok({ authorisationId: payment.collectRef, status: "awaiting_user_approval", instructions: this.approveText(payment) });
    }
    if (code !== "0001" && code !== "0000") return this.unavailable(r, "start the approval");
    // Hubtel reports what it will ask the sender for. If that isn't the total we showed, the
    // sender must decline it; a payment like that is never paid out.
    const charged = fromHubtelAmount(dataOf(r.body).AmountCharged);
    if (charged !== null && charged !== payment.quote.total) {
      this.store.flag(payment.transactionId, `amount_mismatch: Hubtel asked for ${charged} pesewas, the app showed ${payment.quote.total}`);
      return fail("fee_changed", `Hubtel's prompt asks for GH₵${(charged / 100).toFixed(2)}, not the GH₵${(payment.quote.total / 100).toFixed(2)} shown here. Decline it on your phone; nothing will be sent.`);
    }
    return ok({ authorisationId: payment.collectRef, status: "awaiting_user_approval", instructions: this.approveText(payment) });
  }

  private approveText(payment: HubtelPayment) {
    const network = HUBTEL_CHANNELS.find((c) => c.channel === payment.payerChannel)!.name;
    return `${network} will ask you to approve GH₵${(payment.quote.total / 100).toFixed(2)} on your phone. Never share your PIN with anyone, including this app.`;
  }

  submitTransaction(transactionId: string, authorisationReference: string): Promise<ProviderResult<TransactionResult>> {
    const running = this.inFlight.get(transactionId);
    if (running) return running;
    const attempt = this.submitOnce(transactionId, authorisationReference).finally(() => this.inFlight.delete(transactionId));
    this.inFlight.set(transactionId, attempt);
    return attempt;
  }

  /** The collection's state at Hubtel: "Paid" (with the amount), "Unpaid", "Refunded", or null if unclear. */
  private async collectionStatus(payment: HubtelPayment): Promise<{ status: "Paid" | "Unpaid" | "Refunded"; amount: Pesewas | null } | { unclear: ProviderResult<never> } | { notFound: true }> {
    const r = await this.http("GET", `${this.host("collectionStatus")}/transactions/${encodeURIComponent(this.config.collectionAccount)}/status?clientReference=${payment.collectRef}`);
    if ("networkError" in r) return { unclear: this.unavailable(r, "check the approval") };
    if (r.status === 404) return { notFound: true };
    const data = dataOf(r.body);
    const status = data.status;
    if (r.status === 200 && codeOf(r.body) === "0000" && (status === "Paid" || status === "Unpaid" || status === "Refunded")) {
      if (text(data.clientReference) && data.clientReference !== payment.collectRef) return { unclear: fail("provider_unavailable", "Hubtel answered about a different payment.") };
      return { status, amount: fromHubtelAmount(data.amount) };
    }
    return { unclear: this.unavailable(r, "check the approval") };
  }

  private async submitOnce(transactionId: string, authorisationReference: string): Promise<ProviderResult<TransactionResult>> {
    const payment = this.store.get(transactionId);
    if (!payment || payment.collectRef !== authorisationReference) {
      return fail("authorisation_not_found", "That approval isn't known here. Check the payment in Hubtel's records before trying again.");
    }
    // The payout was already asked for: never again. Its status settles it.
    if (payment.payoutRequested) return this.payoutResult(payment);

    // 1. Did the sender approve (and Hubtel collect) exactly the total?
    const collected = await this.collectionStatus(payment);
    if ("unclear" in collected) return collected.unclear;
    if ("notFound" in collected || collected.status === "Unpaid") {
      // The status check has no "failed" value; Hubtel's callback says 2001 when the sender
      // declines (or the prompt expires). Stopping is the safe direction: nothing is paid out,
      // and a collection that is somehow Paid later shows in the daily review.
      if (this.store.receiveFailed(payment.collectRef)) return fail("authorisation_declined", "The payment wasn't approved on your phone, so nothing was sent.");
      return fail("authorisation_not_approved", "Waiting for you to approve on your phone.");
    }
    if (collected.status === "Refunded") return fail("authorisation_declined", "Hubtel says this payment was refunded, so nothing was sent.");
    const mismatch = this.store.flagged(transactionId);
    if (mismatch?.startsWith("amount_mismatch") || (collected.amount !== null && collected.amount !== payment.quote.total)) {
      // Never pay out an amount that doesn't match what the sender approved.
      this.store.flag(transactionId, `amount_mismatch: collected ${collected.amount ?? "?"} pesewas, quoted ${payment.quote.total}`);
      return ok({ providerReference: payment.payoutRef, status: "unknown" });
    }

    // 2. Pay the recipient, once.
    payment.payoutRequested = true;
    this.store.save(payment);
    const sent = await this.http("POST", `${this.host("send")}/api/merchants/${encodeURIComponent(this.config.disbursementAccount)}/send/mobilemoney`, {
      RecipientName: payment.payeeName,
      RecipientMsisdn: payment.payeeMsisdn,
      Channel: payment.payeeChannel,
      Amount: toHubtelAmount(payment.quote.amount),
      PrimaryCallbackURL: this.callbackUrl("send"),
      Description: (payment.note ? `${payment.note}: Voice Finance payment` : "Voice Finance payment").slice(0, 100),
      ClientReference: payment.payoutRef,
    });
    if ("networkError" in sent || sent.status >= 500) {
      // We don't know whether Hubtel took it: never resend; the payout status check settles it.
      return ok({ providerReference: payment.payoutRef, status: "unknown" });
    }
    const code = codeOf(sent.body);
    if (code === "0001") return ok({ providerReference: payment.payoutRef, status: "processing" });
    if (code === "0000") return ok({ providerReference: payment.payoutRef, status: "successful" });
    // Refused outright (for example 4075, not enough in the disbursement account): the sender's
    // money was collected, so the team must return it. Not "failed": money did move.
    this.store.flag(transactionId, `payout_refused: code ${code ?? `HTTP ${sent.status}`}`);
    return ok({ providerReference: payment.payoutRef, status: "unknown" });
  }

  private async payoutResult(payment: HubtelPayment): Promise<ProviderResult<TransactionResult>> {
    const now = await this.getTransactionStatus(payment.payoutRef);
    return ok({ providerReference: payment.payoutRef, status: now.ok ? now.value.status : "unknown" });
  }

  /**
   * The payout's state (Send Money status check). Hubtel documents "success"; it doesn't
   * publish every other value, so anything else stays "unknown" and is flagged for the team,
   * never read as a failure.
   */
  async getTransactionStatus(providerReference: string): Promise<ProviderResult<TransactionStatusResult>> {
    const payment = this.store.getByRef(providerReference);
    if (!payment || payment.payoutRef !== providerReference) return fail("transaction_not_found", "No payment with that reference.");
    if (!payment.payoutRequested) return ok({ providerReference, status: "unknown" });
    const r = await this.http("GET", `${this.host("payoutStatus")}/api/merchants/${encodeURIComponent(this.config.disbursementAccount)}/transactions/status?clientReference=${providerReference}`);
    if ("networkError" in r) return this.unavailable(r, "check the payment");
    const data = dataOf(r.body);
    if (r.status === 200 && String(data.transactionStatus ?? "").toLowerCase() === "success") {
      if (text(data.ClientReference) && data.ClientReference !== providerReference) return fail("provider_unavailable", "Hubtel answered about a different payment.");
      return ok({ providerReference, status: "successful" as ProviderStatus });
    }
    if (r.status === 200 || r.status === 404) {
      const value = text(data.transactionStatus) ?? (r.status === 404 ? "not found" : "no status");
      this.store.flag(payment.transactionId, `payout_unclear: ${value}`);
      return ok({ providerReference, status: "unknown" });
    }
    return this.unavailable(r, "check the payment");
  }

  // ---- Not offered ----

  async createMandate(_request: MandateRequest): Promise<ProviderResult<MandateResult>> {
    return fail("unsupported_capability", "Standing approvals aren't available with this connection.");
  }
  async revokeMandate(_mandateId: string): Promise<ProviderResult<void>> {
    return fail("unsupported_capability", "Standing approvals aren't available with this connection.");
  }
  async debitUnderMandate(_request: MandateDebitRequest): Promise<ProviderResult<TransactionResult>> {
    return fail("unsupported_capability", "Standing approvals aren't available with this connection.");
  }
}

// ---- SMS ----

export type HubtelSmsConfig = {
  clientId: string;
  clientSecret: string;
  /** The sender name Hubtel approved (at most 11 characters). */
  from: string;
  host?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/**
 * Hubtel SMS (decision 6): POST /v1/messages/send with Basic auth (the SMS Client ID and
 * Secret, not the payment keys). Status 0 means accepted for delivery. Throws if not accepted,
 * so the sign-in code is withdrawn and the app is told.
 */
export function hubtelSms(config: HubtelSmsConfig) {
  if (!/^.{1,11}$/.test(config.from)) throw new Error("The SMS sender name must be 1 to 11 characters (Hubtel's rule).");
  const f = config.fetch ?? fetch;
  return {
    name: "Hubtel SMS",
    async send(toE164: string, content: string): Promise<void> {
      const res = await f(`${(config.host ?? HUBTEL_HOSTS.sms).replace(/\/$/, "")}/v1/messages/send`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ From: config.from, To: toE164.replace(/^\+/, ""), Content: content }),
        signal: AbortSignal.timeout(config.timeoutMs ?? 20_000),
      });
      let body: Record<string, unknown> = {};
      try {
        body = rec(JSON.parse(await res.text()));
      } catch {
        body = {};
      }
      // Never log the message itself: it holds a sign-in code.
      if ((res.status !== 200 && res.status !== 201) || body.status !== 0) {
        throw new Error(`Hubtel didn't accept the SMS (HTTP ${res.status}${typeof body.status === "number" ? `, status ${body.status}` : ""}).`);
      }
    },
  };
}
