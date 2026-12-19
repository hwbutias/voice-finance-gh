/**
 * ApiPushAdapter: the API_PUSH rail on top of the app's provider contract
 * (src/provider/types.ts). In production that provider is Hubtel (src/provider/hubtel.ts, built
 * from Hubtel's own documents): it collects from the sender's wallet (they approve with their own
 * PIN on the network's prompt) and pays the recipient's wallet from the business's balance.
 *
 * Rules on this rail:
 * - The recipient's registered name comes from the provider before anything is confirmed.
 * - The person confirms the same name and total they were shown, before the quote expires.
 * - One transaction ID per attempt is the idempotency key; nothing is ever sent twice.
 * - A pending or unclear status is never retried: it is locked for reconciliation.
 * - Success only on the provider's final "successful".
 * Hubtel's callbacks are already handled by the server (IP-restricted, checked against Hubtel's
 * status API); this adapter only reads status.
 */
import { normalizeGhanaPhone } from "../../phone.js";
import { pesewas, type Pesewas } from "../../money.js";
import type { FinancialProviderAdapter, ProviderCapabilities } from "../../provider/types.js";
import { intentProblems } from "../catalog.js";
import type { ApiCapabilities, BankApiCapabilities, PaymentIntent } from "../types.js";

/** The send flows Hubtel's channels cover (MTN, Telecel and AT wallets, any network to any network). */
export const HUBTEL_SEND_FLOWS = ["MTN_SEND_MOMO", "MTN_SEND_OTHER_NETWORK", "TELECEL_SEND_MOMO", "AT_SEND_MOMO"] as const;

/**
 * What the router may send to this provider. A simulated provider never counts (real only), and
 * a send needs the name check, a quote, the person's approval and a status check.
 */
export function apiCapabilitiesFor(caps: ProviderCapabilities, coveredFlowIds: readonly string[]): ApiCapabilities {
  const has = (c: ProviderCapabilities["capabilities"][number]) => caps.capabilities.includes(c);
  const sends = !caps.demo && caps.kind === "mobile_money" && has("verify_recipient") && has("quote") && has("authorise") && has("status");
  return { collections: sends, disbursements: sends, flowIds: sends ? [...coveredFlowIds] : [] };
}

/**
 * Bank payouts over GIP, only when the provider's documents cover them. Hubtel's documents in this
 * repository don't (its adapter refuses bank accounts), so for Hubtel this is null and the bank
 * router never picks the GIP rail.
 */
export function bankApiCapabilitiesFor(documented: { minGhs: number; maxGhs: number } | null): BankApiCapabilities | null {
  if (!documented) return null;
  return { momoCollection: true, gipPayout: true, accountNameEnquiry: true, minGhs: documented.minGhs, maxGhs: documented.maxGhs };
}

export type PreparedApiPayment = {
  /** Our ID for this attempt: the provider never debits twice for it. */
  transactionId: string;
  sourceAccountId: string;
  recipientPhoneE164: string;
  /** From the provider. Never guessed. */
  recipientName: string;
  recipientNetwork: string;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  quoteId: string;
  expiresAt: string;
  reference: string | null;
};

export type ApiPushStatus = "SUCCESS" | "FAILED" | "PENDING" | "PENDING_RECONCILE";

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string; message: string };

/** A GH₵ amount from an intent, to the pesewa. */
export function toPesewas(amountGhs: number): Pesewas {
  return pesewas(Math.round(amountGhs * 100));
}

export class ApiPushAdapter {
  constructor(private readonly provider: FinancialProviderAdapter) {}

  /** Checks the recipient's name and gets the fee. Nothing moves. */
  async prepare(intent: PaymentIntent, sourceAccountId: string, transactionId: string): Promise<Outcome<PreparedApiPayment>> {
    if (intent.type !== "SEND_MOMO" && intent.type !== "SEND_OTHER_NETWORK") return { ok: false, error: "unsupported", message: "This rail only sends to mobile money numbers." };
    const problems = intentProblems(intent);
    if (problems.length > 0) return { ok: false, error: "invalid_intent", message: problems.join("; ") };
    const phone = normalizeGhanaPhone(intent.recipient.phone ?? "");
    if (!phone.ok) return { ok: false, error: "invalid_intent", message: "Not a Ghana mobile number." };

    const name = await this.provider.verifyRecipient({ phoneE164: phone.phone.e164 });
    if (!name.ok) return { ok: false, error: name.error, message: name.message };
    const quote = await this.provider.quoteTransaction({
      transactionId,
      sourceAccountId,
      amount: toPesewas(intent.amountGhs!),
      recipientPhoneE164: phone.phone.e164,
      ...(intent.reference ? { note: intent.reference } : {}),
    });
    if (!quote.ok) return { ok: false, error: quote.error, message: quote.message };
    return {
      ok: true,
      value: {
        transactionId,
        sourceAccountId,
        recipientPhoneE164: phone.phone.e164,
        recipientName: name.value.registeredName,
        recipientNetwork: name.value.network,
        amount: quote.value.amount,
        fee: quote.value.fee,
        total: quote.value.total,
        quoteId: quote.value.quoteId,
        expiresAt: quote.value.expiresAt,
        reference: intent.reference,
      },
    };
  }

  /**
   * The person confirmed: ask the provider to send its approval prompt to their phone. Refused if
   * what they confirmed isn't what was prepared, or the quote has expired.
   */
  async authorise(payment: PreparedApiPayment, confirmed: { recipientName: string; total: Pesewas }, nowIso: string): Promise<Outcome<{ authorisationId: string; instructions: string }>> {
    if (confirmed.recipientName !== payment.recipientName || confirmed.total !== payment.total) {
      return { ok: false, error: "confirmation_mismatch", message: "The name or total confirmed isn't what was shown. Start again." };
    }
    if (Date.parse(nowIso) >= Date.parse(payment.expiresAt)) return { ok: false, error: "quote_expired", message: "The fee quote has expired. Get a new one." };
    const r = await this.provider.initiateAuthorisation({ transactionId: payment.transactionId, quoteId: payment.quoteId });
    return r.ok ? { ok: true, value: { authorisationId: r.value.authorisationId, instructions: r.value.instructions } } : { ok: false, error: r.error, message: r.message };
  }

  /**
   * After the person approved on their phone: the provider sends the money. Idempotent per
   * transaction (the provider contract requires it): a repeat returns the first result and never
   * pays twice. "Not approved yet" means keep waiting; it is not a failure.
   */
  async submit(payment: PreparedApiPayment, authorisationId: string): Promise<Outcome<{ providerReference: string; status: ApiPushStatus }> | { ok: false; error: "awaiting_approval"; message: string }> {
    const r = await this.provider.submitTransaction(payment.transactionId, authorisationId);
    if (!r.ok) {
      if (r.error === "authorisation_not_approved") return { ok: false, error: "awaiting_approval", message: r.message };
      return { ok: false, error: r.error, message: r.message };
    }
    const status: ApiPushStatus = r.value.status === "successful" ? "SUCCESS" : r.value.status === "failed" ? "FAILED" : r.value.status === "unknown" ? "PENDING_RECONCILE" : "PENDING";
    return { ok: true, value: { providerReference: r.value.providerReference, status } };
  }

  /**
   * The provider's status. Still pending after the deadline (or the check itself failing):
   * PENDING_RECONCILE, never a retry. Only "successful" is success.
   */
  async status(providerReference: string, submittedAtIso: string, nowIso: string, reconcileAfterMinutes = 30): Promise<ApiPushStatus> {
    const r = await this.provider.getTransactionStatus(providerReference);
    const overdue = Date.parse(nowIso) - Date.parse(submittedAtIso) >= reconcileAfterMinutes * 60_000;
    if (!r.ok) return "PENDING_RECONCILE";
    switch (r.value.status) {
      case "successful":
        return "SUCCESS";
      case "failed":
        return "FAILED";
      case "processing":
      case "pending":
        return overdue ? "PENDING_RECONCILE" : "PENDING";
      case "unknown":
        return "PENDING_RECONCILE";
    }
  }
}
