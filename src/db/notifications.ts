/**
 * Stored notifications (migration 11). Server-only.
 *
 * Payments notify from TransactionRepository (whenever a payment reaches a
 * final or delayed status, whichever route found out); incoming money and
 * rule decisions notify from the automation API.
 */

import { randomUUID } from "node:crypto";
import { findBank, parseBankRecipient } from "../banks.js";
import { findBiller, maskReference, parseBillRecipient } from "../billers.js";
import { reminderDue } from "../reminders.js";
import { findAgent, parseCashRecipient } from "../cash.js";
import type { Transaction } from "../lifecycle.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";
import { paymentDedupeKey, paymentNotice, tellApart, type NotificationData, type NotificationKind, type StoredNotification } from "../notifications.js";
import type { Database } from "./database.js";

type Row = { id: string; kind: NotificationKind; data: string; created_at: string; read_at: string | null };

const fromRow = (r: Row): StoredNotification => ({ id: r.id, kind: r.kind, data: JSON.parse(r.data) as NotificationData, createdAt: r.created_at, readAt: r.read_at });

/** Told about every new notification, e.g. to send it as a push alert. One listener per database. */
const listeners = new WeakMap<Database, (userId: string, notice: StoredNotification) => void>();
export function onNewNotification(db: Database, listener: (userId: string, notice: StoredNotification) => void): void {
  listeners.set(db, listener);
}

export class NotificationRepository {
  constructor(private readonly db: Database) {}

  /** Store a notification once per dedupe key. Returns true if it is new. */
  add(userId: string, kind: NotificationKind, data: NotificationData, dedupeKey: string, now: Date): boolean {
    const id = `ntf_${randomUUID()}`;
    const result = this.db
      .prepare("INSERT INTO notifications (id, user_id, kind, data, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING")
      .run(id, userId, kind, JSON.stringify(data), dedupeKey, now.toISOString());
    const added = Number(result.changes) === 1;
    if (added) listeners.get(this.db)?.(userId, { id, kind, data, createdAt: now.toISOString(), readAt: null });
    return added;
  }

  /** Newest first. */
  list(userId: string, limit = 50): StoredNotification[] {
    const rows = this.db
      .prepare("SELECT id, kind, data, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?")
      .all(userId, limit) as Row[];
    return rows.map(fromRow);
  }

  unread(userId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").get(userId) as { n: number }).n;
  }

  /** false: no such notification for this user. */
  markRead(userId: string, id: string, now: Date): boolean {
    const found = this.db.prepare("SELECT 1 FROM notifications WHERE id = ? AND user_id = ?").get(id, userId);
    if (!found) return false;
    this.db.prepare("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?").run(now.toISOString(), id, userId);
    return true;
  }

  markAllRead(userId: string, now: Date): number {
    return Number(this.db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(now.toISOString(), userId).changes);
  }

  /**
   * Called when a payment's status changes. Interim statuses do nothing;
   * final and delayed ones notify once each.
   */
  paymentChanged(userId: string, tx: Transaction, now: Date): void {
    const rule = this.db
      .prepare(
        `SELECT r.id, r.name FROM automation_transfers t
           JOIN automation_executions e ON e.id = t.execution_id
           JOIN automation_rules r ON r.id = e.rule_id AND r.user_id = t.user_id
         WHERE t.transaction_id = ?`,
      )
      .get(tx.id) as { id: string; name: string } | undefined;
    let kind = paymentNotice(tx.status, rule !== undefined);
    if (!kind) return;
    const cash = parseCashRecipient(tx.details.recipientId);
    // A cash deposit that went through is money in, not money out.
    if (cash?.kind === "cash_in" && kind === "payment_succeeded") kind = "money_received";
    const data: NotificationData = {
      transaction_id: tx.id,
      amount_minor: tx.details.amount,
      ...tellApart(this.account(userId, tx.details.sourceAccountId), { name: this.counterparty(tx), masked: maskedRecipient(tx.details.recipientId) }),
      ...(rule ? { rule_id: rule.id, rule_name: rule.name } : {}),
      ...(cash ? { cash: cash.kind } : {}),
      ...(kind === "payment_delayed" ? { reference: tx.providerReference } : {}),
    };
    this.add(userId, kind, data, paymentDedupeKey(tx.id, kind), now);
  }

  /**
   * Bill reminders that are due today: one notification per saved biller and
   * due date. Run whenever notifications are read, so nothing needs a scheduler.
   */
  remindBills(userId: string, now: Date): number {
    const rows = this.db
      .prepare(
        `SELECT r.saved_biller_id, r.due_day, r.days_before, s.biller_id, s.reference, s.nickname
           FROM bill_reminders r JOIN saved_billers s ON s.id = r.saved_biller_id
          WHERE r.user_id = ? AND s.user_id = ?`,
      )
      .all(userId, userId) as Array<{ saved_biller_id: string; due_day: number; days_before: number; biller_id: string; reference: string; nickname: string | null }>;
    let added = 0;
    for (const row of rows) {
      const due = reminderDue({ dueDay: row.due_day, daysBefore: row.days_before }, now);
      const biller = findBiller(row.biller_id);
      if (!due || !biller) continue;
      const data: NotificationData = {
        saved_biller_id: row.saved_biller_id,
        counterparty: row.nickname ?? biller.name,
        reference_masked: maskReference(biller, row.reference),
        due_date: due,
      };
      if (this.add(userId, "bill_due", data, `bill:${row.saved_biller_id}:${due}`, now)) added++;
    }
    return added;
  }

  accountName(userId: string, accountId: string): string | null {
    return this.account(userId, accountId).name;
  }

  /** The user's account by name, with its stored (already masked) number. */
  private account(userId: string, accountId: string): { name: string | null; masked: string | null } {
    const row = this.db.prepare("SELECT display_name, identifier_masked FROM financial_accounts WHERE id = ? AND user_id = ?").get(accountId, userId) as
      | { display_name: string; identifier_masked: string }
      | undefined;
    return { name: row?.display_name ?? null, masked: row?.identifier_masked ?? null };
  }

  /** Who the payment went to, as the user would recognise it. Never a full number. */
  private counterparty(tx: Transaction): string | null {
    const id = tx.details.recipientId;
    const cash = parseCashRecipient(id);
    if (cash) return findAgent(cash.agentCode)?.name ?? null;
    const bill = parseBillRecipient(id);
    if (bill) return findBiller(bill.billerId)?.name ?? null;
    const context = this.db.prepare("SELECT recipient_name FROM transaction_provider_context WHERE transaction_id = ?").get(tx.id) as { recipient_name: string | null } | undefined;
    if (context?.recipient_name) return context.recipient_name;
    const bank = parseBankRecipient(id);
    return bank ? (findBank(bank.bankCode)?.name ?? null) : null;
  }
}

/** A phone recipient's number, masked; null for billers, banks and agents. */
function maskedRecipient(recipientId: string): string | null {
  const phone = normalizeGhanaPhone(recipientId);
  return phone.ok ? maskPhone(phone.phone) : null;
}
