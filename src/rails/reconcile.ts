/**
 * Stuck bank and bank↔MoMo transfers: never sent twice, and a dossier the person can give the
 * bank or partner. Builds on dispute.ts's masking.
 */
import { maskIdentifier } from "../dispute.js";
import { findBankEntry } from "./catalog.js";
import type { BankDisputeDossier, BankTxn, ErrorClass } from "./types.js";

/**
 * The reconcile window. The owner's brief gives 30 minutes as GIP's usual resolution time; confirm
 * with the partner and GhIPSS before showing it to customers as a promise.
 */
export const GIP_RECONCILE_MINUTES = 30;

/** A timeout or unknown status: lock the transfer until its status is known. Never resubmit. */
export function lockForReconcile(txn: BankTxn, nowIso: string): BankTxn {
  if (txn.status === "SUCCESS" || txn.status === "FAILED") return txn;
  return {
    ...txn,
    status: "PENDING_GIP_RECONCILE",
    reconcileAfterIso: txn.reconcileAfterIso ?? new Date(Date.parse(nowIso) + GIP_RECONCILE_MINUTES * 60_000).toISOString(),
  };
}

/** Only a transfer known to have failed may be tried again (as a new transfer with a new reference). */
export function mayRetry(txn: BankTxn): boolean {
  return txn.status === "FAILED";
}

/**
 * Removes anything secret-looking and masks long numbers from a USSD reply before it is kept:
 * text after a PIN/OTP prompt is dropped, and runs of 7+ digits keep only their last 4.
 */
export function redactUssdSnippet(text: string | null): string | null {
  if (text === null) return null;
  const cut = text.split(/\b(?:pin|otp|passcode|password|secret|security code)\b/i)[0] ?? "";
  const masked = cut.replace(/\d{7,}/g, (digits) => `•••${digits.slice(-4)}`).replace(/\s+/g, " ").trim();
  return masked.slice(0, 200) || null;
}

export function buildBankDisputeDossier(txn: BankTxn, errorClass: ErrorClass, ussdResponse: string | null, nowIso: string): BankDisputeDossier {
  const locked = errorClass === "PROVIDER_FAILED" ? txn : lockForReconcile(txn, nowIso);
  const bank = findBankEntry(txn.bankCode);
  return {
    txnRef: txn.txnRef,
    sourceRail: txn.sourceRail,
    destRail: txn.destRail,
    bankCode: txn.bankCode,
    maskedAccountLast4: txn.accountNumber ? maskIdentifier(txn.accountNumber) : null,
    amountGhs: txn.amountGhs,
    timestampIso: txn.submittedAtIso,
    errorClass,
    bankTollFreeLookup: {
      bankCode: txn.bankCode,
      bankName: bank?.name ?? txn.bankCode,
      phone: null,
      note: "No verified customer-service number in the catalog yet: use the number on the bank's official website or card.",
    },
    ussdResponseSnippetRedacted: redactUssdSnippet(ussdResponse),
    status: locked.status,
    reconcileAfterIso: locked.reconcileAfterIso ?? null,
  };
}
