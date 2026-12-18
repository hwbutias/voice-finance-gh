/**
 * Saving and loading transactions.
 *
 * The lifecycle (src/lifecycle.ts) decides what may happen; this layer makes
 * sure what is saved is exactly what the lifecycle decided, even when two
 * requests arrive at once:
 *
 *  - apply() loads, transitions and saves inside one database transaction.
 *    A refused event changes nothing.
 *  - Every row has a version. Saving from an out-of-date copy is refused
 *    ("stale_version") instead of overwriting someone else's change.
 *  - History can only grow; a save that rewrites past entries is refused.
 *  - An idempotency key makes "create" safe to retry: the same request returns
 *    the same transaction; a different request with the same key is refused.
 *  - A provider callback is stored once, however many times it arrives.
 */

import { pesewas } from "../money.js";
import {
  transition,
  type HistoryEntry,
  type ProviderStatus,
  type Transaction,
  type TransactionDetails,
  type TransactionEvent,
  type TransactionStatus,
  type TransitionError,
} from "../lifecycle.js";
import type { ProviderCallback } from "../dispute.js";
import { inTransaction, type Database } from "./database.js";
import { NotificationRepository } from "./notifications.js";

/** createdAt / updatedAt: when the payment was started and last changed (ISO times). */
export type Stored = { transaction: Transaction; version: number; userId: string; createdAt: string; updatedAt: string };

/** What the provider told us while preparing the payment. Names come from the provider, never guessed. */
export type ProviderContext = {
  providerId: string;
  recipientName: string | null;
  recipientNetwork: string | null;
  quoteId: string | null;
  quoteExpiresAt: string | null;
  authorisationId: string | null;
};

export type RepositoryError =
  | "not_found"
  | "stale_version"
  | "history_rewritten"
  | "idempotency_conflict"
  | "duplicate_provider_reference"
  | TransitionError;

export type RepoResult<T> = { ok: true; value: T } | { ok: false; error: RepositoryError; message: string };

type TransactionRow = {
  id: string;
  user_id: string;
  status: TransactionStatus;
  amount_minor: number;
  fee_minor: number | null;
  source_account_id: string;
  recipient_id: string;
  confirmed_details_json: string | null;
  authorisation_reference: string | null;
  provider_reference: string | null;
  idempotency_key: string | null;
  version: number;
  created_at: string;
  updated_at: string;
};

type EventRow = { from_status: TransactionStatus; to_status: TransactionStatus; event: HistoryEntry["event"]; at: string };

const fail = <T>(error: RepositoryError, message: string): RepoResult<T> => ({ ok: false, error, message });

export class TransactionRepository {
  constructor(private readonly db: Database) {}

  /**
   * Save a new transaction (normally a draft from createTransaction).
   * With an idempotency key, retrying the same request returns the original.
   */
  create(
    userId: string,
    transaction: Transaction,
    options: { now: Date; idempotencyKey?: string },
  ): RepoResult<Stored & { created: boolean }> {
    return inTransaction(this.db, () => {
      if (options.idempotencyKey !== undefined) {
        const existing = this.db
          .prepare("SELECT id, idempotency_fingerprint FROM transactions WHERE user_id = ? AND idempotency_key = ?")
          .get(userId, options.idempotencyKey) as { id: string; idempotency_fingerprint: string | null } | undefined;
        if (existing) {
          const stored = this.load(existing.id);
          if (!stored) return fail("not_found", "Transaction not found.");
          // Compare with the original request: the payment itself may have moved on (fee quoted, amount changed).
          if (existing.idempotency_fingerprint !== fingerprint(transaction.details)) {
            return fail("idempotency_conflict", "This request key was already used for a different transaction.");
          }
          return { ok: true, value: { ...stored, created: false } };
        }
      }
      const at = options.now.toISOString();
      this.db
        .prepare(
          `INSERT INTO transactions (id, user_id, status, amount_minor, fee_minor, source_account_id, recipient_id,
             confirmed_details_json, authorisation_reference, provider_reference, idempotency_key, idempotency_fingerprint, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          transaction.id,
          userId,
          transaction.status,
          transaction.details.amount,
          transaction.details.fee,
          transaction.details.sourceAccountId,
          transaction.details.recipientId,
          transaction.confirmedDetails ? JSON.stringify(transaction.confirmedDetails) : null,
          transaction.authorisationReference,
          transaction.providerReference,
          options.idempotencyKey ?? null,
          options.idempotencyKey === undefined ? null : fingerprint(transaction.details),
          at,
          at,
        );
      this.insertEvents(transaction.id, transaction.history, 0);
      return { ok: true, value: { transaction, version: 1, userId, createdAt: options.now.toISOString(), updatedAt: options.now.toISOString(), created: true } };
    });
  }

  get(id: string): Stored | null {
    return this.load(id);
  }

  listByUser(userId: string, limit = 50): Stored[] {
    const rows = this.db
      .prepare("SELECT id FROM transactions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?")
      .all(userId, limit) as Array<{ id: string }>;
    return rows.map((r) => this.load(r.id)).filter((s): s is Stored => s !== null);
  }

  /**
   * Save a changed transaction. `expectedVersion` is the version it was loaded
   * at; if someone saved in between, this is refused.
   */
  save(transaction: Transaction, expectedVersion: number, now: Date): RepoResult<Stored> {
    return inTransaction(this.db, () => this.saveInside(transaction, expectedVersion, now));
  }

  /** Load, apply one lifecycle event and save, all at once. The usual way to change a transaction. */
  apply(id: string, event: TransactionEvent, now: Date): RepoResult<Stored> {
    return inTransaction(this.db, () => {
      const stored = this.load(id);
      if (!stored) return fail<Stored>("not_found", "Transaction not found.");
      const next = transition(stored.transaction, event, now);
      if (!next.ok) return fail<Stored>(next.error, next.message);
      if (next.transaction === stored.transaction) return { ok: true, value: stored }; // no-op (e.g. same provider status)
      return this.saveInside(next.transaction, stored.version, now);
    });
  }

  /**
   * Store a provider callback once. Returns duplicate: true if this exact
   * callback was already stored; nothing is written then.
   */
  recordCallback(transactionId: string, callback: ProviderCallback): { duplicate: boolean } {
    const dedupeKey = `${callback.providerReference}|${callback.status}|${callback.channel}|${callback.receivedAt}`;
    const result = this.db
      .prepare(
        `INSERT INTO provider_callbacks (transaction_id, provider_reference, status, channel, received_at, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING`,
      )
      .run(transactionId, callback.providerReference, callback.status, callback.channel, callback.receivedAt, dedupeKey);
    return { duplicate: Number(result.changes) === 0 };
  }

  callbacks(transactionId: string): ProviderCallback[] {
    const rows = this.db
      .prepare("SELECT provider_reference, status, channel, received_at FROM provider_callbacks WHERE transaction_id = ? ORDER BY received_at, id")
      .all(transactionId) as Array<{ provider_reference: string; status: ProviderStatus; channel: ProviderCallback["channel"]; received_at: string }>;
    return rows.map((r) => ({ providerReference: r.provider_reference, status: r.status, channel: r.channel, receivedAt: r.received_at }));
  }

  setContext(transactionId: string, context: ProviderContext, now: Date): void {
    this.db
      .prepare(
        `INSERT INTO transaction_provider_context (transaction_id, provider_id, recipient_name, recipient_network, quote_id, quote_expires_at, authorisation_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (transaction_id) DO UPDATE SET provider_id = excluded.provider_id, recipient_name = excluded.recipient_name,
           recipient_network = excluded.recipient_network, quote_id = excluded.quote_id, quote_expires_at = excluded.quote_expires_at,
           authorisation_id = excluded.authorisation_id, updated_at = excluded.updated_at`,
      )
      .run(transactionId, context.providerId, context.recipientName, context.recipientNetwork, context.quoteId, context.quoteExpiresAt, context.authorisationId, now.toISOString());
  }

  getContext(transactionId: string): ProviderContext | null {
    const r = this.db.prepare("SELECT * FROM transaction_provider_context WHERE transaction_id = ?").get(transactionId) as
      | { provider_id: string; recipient_name: string | null; recipient_network: string | null; quote_id: string | null; quote_expires_at: string | null; authorisation_id: string | null }
      | undefined;
    return r
      ? { providerId: r.provider_id, recipientName: r.recipient_name, recipientNetwork: r.recipient_network, quoteId: r.quote_id, quoteExpiresAt: r.quote_expires_at, authorisationId: r.authorisation_id }
      : null;
  }

  // ---- internals ------------------------------------------------------------------

  private saveInside(transaction: Transaction, expectedVersion: number, now: Date): RepoResult<Stored> {
    const stored = this.load(transaction.id);
    if (!stored) return fail("not_found", "Transaction not found.");
    if (stored.version !== expectedVersion) {
      return fail("stale_version", "This transaction changed since it was loaded. Load it again and retry.");
    }
    const old = stored.transaction.history;
    const rewritten = transaction.history.length < old.length || old.some((entry, i) => !sameEntry(entry, transaction.history[i]));
    if (rewritten) return fail("history_rewritten", "Transaction history can only be added to.");

    if (transaction.providerReference !== null) {
      const clash = this.db
        .prepare("SELECT id FROM transactions WHERE provider_reference = ? AND id <> ?")
        .get(transaction.providerReference, transaction.id);
      if (clash) return fail("duplicate_provider_reference", "This provider reference belongs to another transaction.");
    }

    const version = expectedVersion + 1;
    const result = this.db
      .prepare(
        `UPDATE transactions SET status = ?, amount_minor = ?, fee_minor = ?, source_account_id = ?, recipient_id = ?,
           confirmed_details_json = ?, authorisation_reference = ?, provider_reference = ?, version = ?, updated_at = ?
         WHERE id = ? AND version = ?`,
      )
      .run(
        transaction.status,
        transaction.details.amount,
        transaction.details.fee,
        transaction.details.sourceAccountId,
        transaction.details.recipientId,
        transaction.confirmedDetails ? JSON.stringify(transaction.confirmedDetails) : null,
        transaction.authorisationReference,
        transaction.providerReference,
        version,
        now.toISOString(),
        transaction.id,
        expectedVersion,
      );
    if (Number(result.changes) !== 1) return fail("stale_version", "This transaction changed since it was loaded.");
    this.insertEvents(transaction.id, transaction.history.slice(old.length), old.length);
    // Same database transaction: the notification exists exactly when the new status does.
    if (transaction.status !== stored.transaction.status) new NotificationRepository(this.db).paymentChanged(stored.userId, transaction, now);
    return { ok: true, value: { transaction, version, userId: stored.userId, createdAt: stored.createdAt, updatedAt: now.toISOString() } };
  }

  /** The user's reference for a payment ("Buy food"), or null. Set once, when it is prepared. */
  setNote(id: string, note: string | null): void {
    this.db.prepare("UPDATE transactions SET note = ? WHERE id = ?").run(note, id);
  }

  noteOf(id: string): string | null {
    const row = this.db.prepare("SELECT note FROM transactions WHERE id = ?").get(id) as { note: string | null } | undefined;
    return row?.note ?? null;
  }

  private insertEvents(transactionId: string, entries: readonly HistoryEntry[], firstSeq: number): void {
    const insert = this.db.prepare("INSERT INTO transaction_events (transaction_id, seq, from_status, to_status, event, at) VALUES (?, ?, ?, ?, ?, ?)");
    entries.forEach((e, i) => insert.run(transactionId, firstSeq + i + 1, e.from, e.to, e.event, e.at));
  }

  private load(id: string): Stored | null {
    const row = this.db.prepare("SELECT * FROM transactions WHERE id = ?").get(id) as TransactionRow | undefined;
    if (!row) return null;
    const events = this.db
      .prepare("SELECT from_status, to_status, event, at FROM transaction_events WHERE transaction_id = ? ORDER BY seq")
      .all(id) as EventRow[];
    const details: TransactionDetails = {
      amount: pesewas(row.amount_minor),
      fee: row.fee_minor === null ? null : pesewas(row.fee_minor),
      sourceAccountId: row.source_account_id,
      recipientId: row.recipient_id,
    };
    const transaction: Transaction = {
      id: row.id,
      status: row.status,
      details,
      confirmedDetails: row.confirmed_details_json ? parseDetails(row.confirmed_details_json) : null,
      authorisationReference: row.authorisation_reference,
      providerReference: row.provider_reference,
      history: events.map((e) => ({ from: e.from_status, to: e.to_status, event: e.event, at: e.at })),
    };
    return { transaction, version: row.version, userId: row.user_id, createdAt: row.created_at, updatedAt: row.updated_at };
  }
}

/** What identifies a "create" request: what the user asked for, before any fee was quoted. */
function fingerprint(details: TransactionDetails): string {
  return JSON.stringify([details.amount, details.sourceAccountId, details.recipientId]);
}

function sameEntry(a: HistoryEntry, b: HistoryEntry | undefined): boolean {
  return b !== undefined && a.from === b.from && a.to === b.to && a.event === b.event && a.at === b.at;
}

function parseDetails(json: string): TransactionDetails {
  const raw = JSON.parse(json) as { amount: number; fee: number | null; sourceAccountId: string; recipientId: string };
  return {
    amount: pesewas(raw.amount),
    fee: raw.fee === null ? null : pesewas(raw.fee),
    sourceAccountId: raw.sourceAccountId,
    recipientId: raw.recipientId,
  };
}
