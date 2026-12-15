/**
 * Transaction lifecycle (PRD §13.1, TXN-01..10; addendum §2).
 *
 *   draft → validating → recipient_verified → awaiting_confirmation
 *     → awaiting_authentication → authorised → submitted → processing
 *     → successful / failed / pending / unknown
 *   plus: cancelled, expired, reversed, disputed
 *
 * A transaction changes state only through events. `transition()` is a pure
 * function: it never edits the transaction passed in, it returns a new one
 * (or an error explaining why the event is not allowed).
 *
 * Safety rules enforced here:
 *  - Only a provider status event can mark a transaction successful.
 *  - Changing amount, recipient, source or fee invalidates any confirmation.
 *  - Details are locked once the provider has authorised the transaction.
 *  - Cancellation is only possible before submission.
 *  - Unknown / pending transactions are never safe to retry blindly.
 *  - Repeated identical provider events are harmless; contradictory ones are refused.
 *  - An automatic transfer (smart automation) skips the per-payment tap only
 *    through "mandate_authorised": the user approved the rule, and the
 *    provider gave a standing approval (mandate) with a ceiling. The history
 *    records that it was authorised by mandate.
 */

import type { Pesewas } from "./money.js";

export const TRANSACTION_STATUSES = [
  "draft",
  "validating",
  "recipient_verified",
  "awaiting_confirmation",
  "awaiting_authentication",
  "authorised",
  "submitted",
  "processing",
  "successful",
  "failed",
  "pending",
  "unknown",
  "cancelled",
  "expired",
  "reversed",
  "disputed",
] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/** The details a user confirms. Changing any of them needs a fresh confirmation. */
export type TransactionDetails = {
  amount: Pesewas;
  /** null until the provider has quoted a fee. */
  fee: Pesewas | null;
  sourceAccountId: string;
  recipientId: string;
};

export type HistoryEntry = {
  from: TransactionStatus;
  to: TransactionStatus;
  event: TransactionEvent["type"];
  at: string;
};

export type Transaction = {
  readonly id: string;
  readonly status: TransactionStatus;
  readonly details: TransactionDetails;
  /** Snapshot of the details the user confirmed; null when not (or no longer) confirmed. */
  readonly confirmedDetails: TransactionDetails | null;
  readonly authorisationReference: string | null;
  readonly providerReference: string | null;
  readonly history: readonly HistoryEntry[];
};

/** Statuses a provider can report for a submitted transaction. */
export type ProviderStatus = "processing" | "successful" | "failed" | "pending" | "unknown";

export type TransactionEvent =
  | { type: "start_validation" }
  | { type: "validation_failed"; reason: string }
  | { type: "recipient_verified" }
  | { type: "fee_quoted"; fee: Pesewas }
  | { type: "request_confirmation" }
  | { type: "user_confirmed" }
  | { type: "change_details"; changes: Partial<TransactionDetails> }
  | { type: "authorisation_approved"; authorisationReference: string }
  | { type: "authorisation_declined" }
  /** An automatic transfer under a rule the user approved; the provider's mandate is the authorisation. */
  | { type: "mandate_authorised"; mandateId: string }
  | { type: "submitted"; providerReference: string }
  | { type: "provider_status"; status: ProviderStatus; providerReference: string }
  | { type: "cancel" }
  | { type: "expire" }
  | { type: "open_dispute" }
  | { type: "dispute_resolved"; outcome: "successful" | "failed" | "reversed" }
  | { type: "reversal_confirmed"; providerReference: string };

export type TransitionError =
  | "event_not_allowed"
  | "fee_not_quoted"
  | "details_locked"
  | "confirmation_mismatch"
  | "missing_reference"
  | "provider_reference_mismatch"
  | "conflicting_provider_status";

export type TransitionResult =
  | { ok: true; transaction: Transaction }
  | { ok: false; error: TransitionError; message: string };

/** States in which the user may still edit details (before authorisation). */
const EDITABLE: readonly TransactionStatus[] = [
  "draft",
  "validating",
  "recipient_verified",
  "awaiting_confirmation",
  "awaiting_authentication",
];

/** Cancellation is only possible before submission. */
const CANCELLABLE: readonly TransactionStatus[] = [...EDITABLE, "authorised"];

/** Approvals can time out while waiting for the user or provider. */
const EXPIRABLE: readonly TransactionStatus[] = [
  "awaiting_confirmation",
  "awaiting_authentication",
  "authorised",
];

/** Money may be moving: only the provider can tell us the outcome. */
const IN_FLIGHT: readonly TransactionStatus[] = ["submitted", "processing", "pending", "unknown"];

/** States that can be disputed (addendum §2: debited but not settled, or wrong outcome). */
const DISPUTABLE: readonly TransactionStatus[] = ["successful", "failed", "pending", "unknown"];

export function createTransaction(
  id: string,
  details: TransactionDetails,
): Transaction {
  return {
    id,
    status: "draft",
    details,
    confirmedDetails: null,
    authorisationReference: null,
    providerReference: null,
    history: [],
  };
}

export function sameDetails(a: TransactionDetails, b: TransactionDetails): boolean {
  return (
    a.amount === b.amount &&
    a.fee === b.fee &&
    a.sourceAccountId === b.sourceAccountId &&
    a.recipientId === b.recipientId
  );
}

/**
 * Is it safe to start a NEW transaction for the same payment?
 * Only when we know for certain no money moved. For unknown, pending or
 * in-flight transactions we must ask the provider first (PRD §35).
 */
export function isSafeToRetry(tx: Transaction): boolean {
  return tx.status === "failed" || tx.status === "cancelled" || tx.status === "expired";
}

function fail(error: TransitionError, message: string): TransitionResult {
  return { ok: false, error, message };
}

function notAllowed(tx: Transaction, event: TransactionEvent): TransitionResult {
  return fail("event_not_allowed", `Event "${event.type}" is not allowed when status is "${tx.status}".`);
}

function moveTo(
  tx: Transaction,
  to: TransactionStatus,
  event: TransactionEvent,
  now: Date,
  changes: Partial<Omit<Transaction, "id" | "status" | "history">> = {},
): TransitionResult {
  return {
    ok: true,
    transaction: {
      ...tx,
      ...changes,
      status: to,
      history: [...tx.history, { from: tx.status, to, event: event.type, at: now.toISOString() }],
    },
  };
}

export function transition(
  tx: Transaction,
  event: TransactionEvent,
  now: Date = new Date(),
): TransitionResult {
  const is = (...statuses: TransactionStatus[]) => statuses.includes(tx.status);

  switch (event.type) {
    case "start_validation":
      return is("draft") ? moveTo(tx, "validating", event, now) : notAllowed(tx, event);

    case "validation_failed":
      return is("validating") ? moveTo(tx, "draft", event, now) : notAllowed(tx, event);

    case "recipient_verified":
      return is("validating") ? moveTo(tx, "recipient_verified", event, now) : notAllowed(tx, event);

    case "fee_quoted":
      // The provider's quote arrives during preparation, before the user has
      // seen or confirmed anything, so it needs no reset. A fee that changes
      // after confirmation is requested must go through change_details instead.
      if (!is("validating", "recipient_verified")) return notAllowed(tx, event);
      return moveTo(tx, tx.status, event, now, { details: { ...tx.details, fee: event.fee } });

    case "request_confirmation":
      if (!is("recipient_verified")) return notAllowed(tx, event);
      if (tx.details.fee === null) {
        return fail("fee_not_quoted", "The fee must be quoted before asking the user to confirm.");
      }
      return moveTo(tx, "awaiting_confirmation", event, now);

    case "user_confirmed":
      if (!is("awaiting_confirmation")) return notAllowed(tx, event);
      return moveTo(tx, "awaiting_authentication", event, now, {
        confirmedDetails: { ...tx.details },
      });

    case "change_details": {
      if (!EDITABLE.includes(tx.status)) {
        return fail("details_locked", `Details cannot change once the transaction is "${tx.status}".`);
      }
      const details = { ...tx.details, ...event.changes };
      if (sameDetails(details, tx.details)) return { ok: true, transaction: tx };
      // Any real change sends the transaction back to draft and voids the confirmation.
      return moveTo(tx, "draft", event, now, { details, confirmedDetails: null });
    }

    case "authorisation_approved":
      if (!is("awaiting_authentication")) return notAllowed(tx, event);
      if (tx.confirmedDetails === null || !sameDetails(tx.confirmedDetails, tx.details)) {
        return fail("confirmation_mismatch", "Details differ from what the user confirmed.");
      }
      if (event.authorisationReference.trim() === "") {
        return fail("missing_reference", "Authorisation needs a provider reference.");
      }
      return moveTo(tx, "authorised", event, now, {
        authorisationReference: event.authorisationReference,
      });

    case "mandate_authorised":
      // Straight from preparation: there is no per-payment confirmation, the
      // user's approval of the rule (and the provider's mandate) covers it.
      if (!is("recipient_verified")) return notAllowed(tx, event);
      if (tx.details.fee === null) return fail("fee_not_quoted", "The fee must be quoted before an automatic transfer.");
      if (event.mandateId.trim() === "") return fail("missing_reference", "An automatic transfer needs the provider's mandate.");
      return moveTo(tx, "authorised", event, now, { confirmedDetails: { ...tx.details }, authorisationReference: event.mandateId });

    case "authorisation_declined":
      return is("awaiting_authentication") ? moveTo(tx, "failed", event, now) : notAllowed(tx, event);

    case "submitted":
      if (!is("authorised")) return notAllowed(tx, event);
      if (event.providerReference.trim() === "") {
        return fail("missing_reference", "Submission needs a provider reference.");
      }
      return moveTo(tx, "submitted", event, now, { providerReference: event.providerReference });

    case "provider_status": {
      if (!IN_FLIGHT.includes(tx.status) && !is("successful", "failed")) return notAllowed(tx, event);
      if (event.providerReference !== tx.providerReference) {
        return fail("provider_reference_mismatch", "Provider reference does not match this transaction.");
      }
      // The same status again (e.g. a duplicate callback) changes nothing.
      if (event.status === tx.status) return { ok: true, transaction: tx };
      if (is("successful", "failed")) {
        return fail(
          "conflicting_provider_status",
          `Provider reported "${event.status}" after "${tx.status}". Needs reconciliation.`,
        );
      }
      return moveTo(tx, event.status, event, now);
    }

    case "cancel":
      return CANCELLABLE.includes(tx.status) ? moveTo(tx, "cancelled", event, now) : notAllowed(tx, event);

    case "expire":
      return EXPIRABLE.includes(tx.status) ? moveTo(tx, "expired", event, now) : notAllowed(tx, event);

    case "open_dispute":
      return DISPUTABLE.includes(tx.status) ? moveTo(tx, "disputed", event, now) : notAllowed(tx, event);

    case "dispute_resolved":
      return is("disputed") ? moveTo(tx, event.outcome, event, now) : notAllowed(tx, event);

    case "reversal_confirmed":
      if (!is("successful")) return notAllowed(tx, event);
      if (event.providerReference !== tx.providerReference) {
        return fail("provider_reference_mismatch", "Provider reference does not match this transaction.");
      }
      return moveTo(tx, "reversed", event, now);
  }
}
