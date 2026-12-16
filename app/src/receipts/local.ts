/**
 * Receipts in the in-browser demo (no server). Built the same way as the
 * server's (src/receipts.ts), issued once per payment and kept for this visit.
 * With "Dev API server" the server issues and stores them instead.
 */
import { buildReceipt, receiptNumber, type Receipt, type ReceiptParts } from "../../../src/receipts.js";

/** Shared by every demo backend, so two receipts never get the same number. */
let issuedCount = 0;

/** One per backend: its own transaction ids, so its own record of what was issued. */
export class LocalReceipts {
  private readonly issued = new Map<string, Receipt>();

  issue(parts: ReceiptParts, now = new Date()): Receipt {
    const existing = this.issued.get(parts.transaction_id);
    if (existing) return existing;
    const at = now.toISOString();
    issuedCount += 1;
    const receipt = buildReceipt(parts, receiptNumber(issuedCount, at), at);
    this.issued.set(parts.transaction_id, receipt);
    return receipt;
  }
}

/** When the provider confirmed success, from the payment's history. */
export const completedAt = (history: ReadonlyArray<{ to: string; at: string }>) => [...history].reverse().find((h) => h.to === "successful")?.at ?? new Date().toISOString();
