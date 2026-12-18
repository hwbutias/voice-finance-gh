/** Hubtel payments in progress and the callbacks Hubtel sent, kept in the app's database. */

import type { Database } from "../db/index.js";
import type { HubtelPayment, HubtelPaymentStore } from "./hubtel.js";

export function sqliteHubtelPaymentStore(db: Database, now: () => Date = () => new Date()): HubtelPaymentStore {
  const upsert = db.prepare(
    `INSERT INTO hubtel_payments (transaction_id, collect_ref, payout_ref, payment_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(transaction_id) DO UPDATE SET payment_json = excluded.payment_json, updated_at = excluded.updated_at`,
  );
  const byTx = db.prepare("SELECT payment_json FROM hubtel_payments WHERE transaction_id = ?");
  const byRef = db.prepare("SELECT payment_json FROM hubtel_payments WHERE collect_ref = ? OR payout_ref = ?");
  // The first reason is kept: a later one never hides why the team was called.
  const setFlag = db.prepare("UPDATE hubtel_payments SET needs_review = ?, updated_at = ? WHERE transaction_id = ? AND needs_review IS NULL");
  const failedCallback = db.prepare("SELECT 1 FROM hubtel_callbacks WHERE kind = 'receive' AND client_reference = ? AND response_code = '2001' LIMIT 1");
  const getFlag = db.prepare("SELECT needs_review FROM hubtel_payments WHERE transaction_id = ?");
  const read = (row: unknown): HubtelPayment | undefined => (row ? (JSON.parse((row as { payment_json: string }).payment_json) as HubtelPayment) : undefined);
  return {
    save(p) {
      const at = now().toISOString();
      upsert.run(p.transactionId, p.collectRef, p.payoutRef, JSON.stringify(p), at, at);
    },
    get: (id) => read(byTx.get(id)),
    getByRef: (ref) => read(byRef.get(ref, ref)),
    flag(id, reason) {
      setFlag.run(reason.slice(0, 300), now().toISOString(), id);
    },
    receiveFailed: (ref) => failedCallback.get(ref) !== undefined,
    flagged: (id) => ((getFlag.get(id) as { needs_review: string | null } | undefined)?.needs_review ?? null),
  };
}

/** Payments the team must handle by hand (the sender's money moved; the payout didn't complete). */
export function hubtelPaymentsToReview(db: Database): { transactionId: string; reason: string; since: string }[] {
  return (
    db.prepare("SELECT transaction_id, needs_review, updated_at FROM hubtel_payments WHERE needs_review IS NOT NULL ORDER BY updated_at").all() as {
      transaction_id: string;
      needs_review: string;
      updated_at: string;
    }[]
  ).map((r) => ({ transactionId: r.transaction_id, reason: r.needs_review, since: r.updated_at }));
}

/**
 * Payments started with Hubtel but never paid out, whose payment in the app has ended
 * (cancelled, declined, expired, failed), started since `since`. Their collections are
 * checked in the daily review: one Hubtel collected anyway must be returned.
 */
export function hubtelEndedWithoutPayout(db: Database, since: Date): string[] {
  const rows = db
    .prepare(
      `SELECT h.transaction_id, h.payment_json FROM hubtel_payments h JOIN transactions t ON t.id = h.transaction_id
       WHERE t.status IN ('cancelled', 'failed', 'expired') AND h.needs_review IS NULL AND h.created_at >= ?`,
    )
    .all(since.toISOString()) as { transaction_id: string; payment_json: string }[];
  return rows.filter((r) => !(JSON.parse(r.payment_json) as { payoutRequested?: boolean }).payoutRequested).map((r) => r.transaction_id);
}

/** Keep a callback exactly as received (Hubtel's callbacks aren't signed: they are records, not decisions). */
export function recordHubtelCallback(db: Database, kind: "receive" | "send", body: unknown, sourceIp: string | null, at: Date): { clientReference: string | null; responseCode: string | null } {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const data = b.Data && typeof b.Data === "object" ? (b.Data as Record<string, unknown>) : {};
  const clientReference = typeof data.ClientReference === "string" ? data.ClientReference.slice(0, 64) : null;
  const responseCode = typeof b.ResponseCode === "string" ? b.ResponseCode.slice(0, 16) : null;
  db.prepare("INSERT INTO hubtel_callbacks (kind, client_reference, response_code, source_ip, body, received_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    kind,
    clientReference,
    responseCode,
    sourceIp,
    JSON.stringify(body ?? null).slice(0, 20_000),
    at.toISOString(),
  );
  return { clientReference, responseCode };
}

/**
 * Callbacks that match no payment started here (an unknown or missing ClientReference), since
 * `since`. They decide nothing; the daily review shows them so the team can ask Hubtel.
 */
export function hubtelUnmatchedCallbacks(db: Database, since: Date): { kind: string; clientReference: string | null; responseCode: string | null; receivedAt: string }[] {
  return (
    db
      .prepare(
        `SELECT c.kind, c.client_reference, c.response_code, c.received_at FROM hubtel_callbacks c
         WHERE c.received_at >= ? AND NOT EXISTS (SELECT 1 FROM hubtel_payments h WHERE h.collect_ref = c.client_reference OR h.payout_ref = c.client_reference)
         ORDER BY c.received_at`,
      )
      .all(since.toISOString()) as { kind: string; client_reference: string | null; response_code: string | null; received_at: string }[]
  ).map((r) => ({ kind: r.kind, clientReference: r.client_reference, responseCode: r.response_code, receivedAt: r.received_at }));
}

/**
 * Payments still waiting for the sender's approval since before `before`. The server checks
 * waiting approvals with Hubtel for a day (payments.ts reconcileApprovals); older ones are
 * listed in the daily review for the team.
 */
export function hubtelStillAwaitingApproval(db: Database, before: Date): { transactionId: string; since: string }[] {
  return (
    db
      .prepare(
        `SELECT h.transaction_id, h.created_at FROM hubtel_payments h JOIN transactions t ON t.id = h.transaction_id
         WHERE t.status = 'awaiting_authentication' AND h.created_at < ? ORDER BY h.created_at`,
      )
      .all(before.toISOString()) as { transaction_id: string; created_at: string }[]
  ).map((r) => ({ transactionId: r.transaction_id, since: r.created_at }));
}

/**
 * Payments whose payout was asked of Hubtel although the payment ended in the app (cancelled,
 * failed, expired): the app and Hubtel disagree. Not yet flagged. The daily review flags them
 * for the team ("payout_after_end").
 */
export function hubtelPayoutAfterEnd(db: Database): string[] {
  const rows = db
    .prepare(
      `SELECT h.transaction_id, h.payment_json FROM hubtel_payments h JOIN transactions t ON t.id = h.transaction_id
       WHERE t.status IN ('cancelled', 'failed', 'expired') AND h.needs_review IS NULL`,
    )
    .all() as { transaction_id: string; payment_json: string }[];
  return rows.filter((r) => (JSON.parse(r.payment_json) as { payoutRequested?: boolean }).payoutRequested === true).map((r) => r.transaction_id);
}
