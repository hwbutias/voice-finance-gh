/**
 * Dispute evidence dossier (addendum v1.1 §2, TXN-10).
 *
 * When money left a wallet or bank but the destination never confirmed it
 * (e.g. MoMo → bank stuck as PENDING or UNKNOWN), we compile a structured,
 * timestamped evidence package for bank / telco support. It becomes the body
 * of POST /support/disputes.
 *
 * Rules:
 *  - Only transactions that were actually submitted can be disputed.
 *  - Evidence must all belong to the same provider reference.
 *  - Account identifiers are masked; the dossier never carries a full number.
 *  - It records whether retry is locked, so support can see no duplicate was sent.
 */

import { isSafeToRetry, type HistoryEntry, type Transaction, type TransactionStatus } from "./lifecycle.js";
import { add, formatCedis, type Pesewas } from "./money.js";
import { maskPhone, normalizeGhanaPhone } from "./phone.js";

/** A response or notification received from the provider about this transaction. */
export type ProviderCallback = {
  receivedAt: string;
  providerReference: string;
  status: string;
  channel: "submit_response" | "status_query" | "webhook";
};

export type DisputeParty = {
  /** Institution code as used by the provider or clearing system. */
  institutionCode: string;
  institutionName: string;
  /** Phone or account number; masked before it goes into the dossier. */
  identifier: string;
};

export type DisputeReason =
  | "debited_not_credited"
  | "status_unknown"
  | "failed_after_debit"
  | "recipient_not_credited";

export type DisputeDossier = {
  dossierVersion: 1;
  dossierId: string;
  generatedAt: string;
  reason: DisputeReason;
  transaction: {
    internalId: string;
    providerReference: string;
    authorisationReference: string | null;
    status: TransactionStatus;
    currency: "GHS";
    amountMinor: Pesewas;
    feeMinor: Pesewas;
    totalMinor: Pesewas;
    submittedAt: string;
    lastUpdatedAt: string;
  };
  source: { institutionCode: string; institutionName: string; accountMasked: string };
  destination: { institutionCode: string; institutionName: string; accountMasked: string };
  /** transaction_events: every lifecycle change, in order. */
  events: HistoryEntry[];
  /** provider_callbacks: every provider response or notification, in order. */
  providerCallbacks: ProviderCallback[];
  /** True while a retry could double-charge: support can see no duplicate was sent. */
  retryLocked: boolean;
  /** Plain-language summary for the support agent. */
  summary: string;
};

export type DossierInput = {
  transaction: Transaction;
  source: DisputeParty;
  destination: DisputeParty;
  callbacks: readonly ProviderCallback[];
  dossierId: string;
  now: Date;
};

export type DossierError = "not_disputable" | "not_submitted" | "fee_unknown" | "callback_mismatch";

export type DossierResult =
  | { ok: true; dossier: DisputeDossier }
  | { ok: false; error: DossierError; message: string };

const DISPUTABLE: readonly TransactionStatus[] = ["pending", "unknown", "failed", "successful", "disputed"];

const REASON: Partial<Record<TransactionStatus, DisputeReason>> = {
  pending: "debited_not_credited",
  unknown: "status_unknown",
  failed: "failed_after_debit",
  successful: "recipient_not_credited",
};

const REASON_TEXT: Record<DisputeReason, string> = {
  debited_not_credited:
    "Funds appear to have been debited from the source, but no credit confirmation has been received from the destination institution.",
  status_unknown:
    "The provider has not returned a final status. The customer may have been debited. No retry has been sent.",
  failed_after_debit: "The provider reported the transaction as failed. The customer reports the funds were not returned.",
  recipient_not_credited: "The provider reported success, but the recipient reports the funds were not received.",
};

/** Mask a phone or account number: "055 ••• 0487" or "••• 6789". */
export function maskIdentifier(identifier: string): string {
  // Already masked (e.g. "055 ••• 0487" from the API): keep it, unless it still shows a long run of digits.
  if (identifier.includes("•") && !/\d{5,}/.test(identifier)) return identifier;
  const phone = normalizeGhanaPhone(identifier);
  if (phone.ok) return maskPhone(phone.phone);
  const digits = identifier.replace(/\D/g, "");
  if (digits.length <= 4) return "••••";
  return `••• ${digits.slice(-4)}`;
}

function utc(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function buildDisputeDossier(input: DossierInput): DossierResult {
  const { transaction: tx, callbacks } = input;

  if (!DISPUTABLE.includes(tx.status)) {
    return { ok: false, error: "not_disputable", message: `A "${tx.status}" transaction cannot be disputed.` };
  }
  const submitted = tx.history.find((entry) => entry.to === "submitted");
  if (tx.providerReference === null || !submitted) {
    return { ok: false, error: "not_submitted", message: "Only transactions sent to the provider can be disputed." };
  }
  if (tx.details.fee === null) {
    return { ok: false, error: "fee_unknown", message: "The transaction has no quoted fee." };
  }
  if (callbacks.some((callback) => callback.providerReference !== tx.providerReference)) {
    return { ok: false, error: "callback_mismatch", message: "Evidence from another transaction was included." };
  }

  // For an already-disputed transaction, the reason comes from the state it was disputed from.
  const effective =
    tx.status === "disputed" ? [...tx.history].reverse().find((entry) => entry.to === "disputed")?.from : tx.status;
  const reason = (effective && REASON[effective]) ?? "debited_not_credited";

  const source = {
    institutionCode: input.source.institutionCode,
    institutionName: input.source.institutionName,
    accountMasked: maskIdentifier(input.source.identifier),
  };
  const destination = {
    institutionCode: input.destination.institutionCode,
    institutionName: input.destination.institutionName,
    accountMasked: maskIdentifier(input.destination.identifier),
  };
  const amount = tx.details.amount;
  const fee = tx.details.fee;
  const lastUpdatedAt = tx.history[tx.history.length - 1]?.at ?? submitted.at;

  const summary =
    `${formatCedis(amount)} (fee ${formatCedis(fee)}) from ${source.institutionName} ${source.accountMasked} ` +
    `to ${destination.institutionName} ${destination.accountMasked}, submitted ${utc(submitted.at)}, ` +
    `provider reference ${tx.providerReference}. ${REASON_TEXT[reason]}`;

  return {
    ok: true,
    dossier: {
      dossierVersion: 1,
      dossierId: input.dossierId,
      generatedAt: input.now.toISOString(),
      reason,
      transaction: {
        internalId: tx.id,
        providerReference: tx.providerReference,
        authorisationReference: tx.authorisationReference,
        status: tx.status,
        currency: "GHS",
        amountMinor: amount,
        feeMinor: fee,
        totalMinor: add(amount, fee),
        submittedAt: submitted.at,
        lastUpdatedAt,
      },
      source,
      destination,
      events: [...tx.history],
      providerCallbacks: [...callbacks],
      retryLocked: !isSafeToRetry(tx),
      summary,
    },
  };
}

/** Plain text for copying or sharing with bank / telco support. */
export function dossierToText(dossier: DisputeDossier): string {
  const t = dossier.transaction;
  const lines = [
    `DISPUTE DOSSIER ${dossier.dossierId}`,
    `Generated: ${utc(dossier.generatedAt)}`,
    "",
    dossier.summary,
    "",
    `Internal transaction ID: ${t.internalId}`,
    `Provider reference: ${t.providerReference}`,
    `Authorisation reference: ${t.authorisationReference ?? "none"}`,
    `Amount: ${formatCedis(t.amountMinor)} (${t.amountMinor} pesewas)`,
    `Fee: ${formatCedis(t.feeMinor)} (${t.feeMinor} pesewas)`,
    `Total: ${formatCedis(t.totalMinor)} (${t.totalMinor} pesewas)`,
    `Source: ${dossier.source.institutionName} [${dossier.source.institutionCode}] ${dossier.source.accountMasked}`,
    `Destination: ${dossier.destination.institutionName} [${dossier.destination.institutionCode}] ${dossier.destination.accountMasked}`,
    `Current status: ${t.status}`,
    `Retry locked: ${dossier.retryLocked ? "yes (no duplicate sent)" : "no"}`,
    "",
    "Transaction events:",
    ...dossier.events.map((e) => `  ${utc(e.at)}  ${e.from} -> ${e.to}  (${e.event})`),
    "",
    "Provider callbacks:",
    ...(dossier.providerCallbacks.length
      ? dossier.providerCallbacks.map((c) => `  ${utc(c.receivedAt)}  ${c.status}  via ${c.channel}`)
      : ["  none received"]),
  ];
  return lines.join("\n");
}
