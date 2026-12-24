/**
 * Notifications (PRD §16 TXN-08, §18 "history and notifications", §41
 * "working application notifications").
 *
 * The server stores what happened as a kind plus a few facts; the app words
 * it in the user's language. Facts never include full phone or account
 * numbers, PINs or codes: only names, masked numbers and amounts.
 *
 * Each notification has a dedupe key, so the same event (a repeated provider
 * callback, a resent incoming-money notice) notifies once.
 */

import type { TransactionStatus } from "./lifecycle.js";

export const NOTIFICATION_KINDS = [
  /** A payment the user made finished. */
  "payment_succeeded",
  "payment_failed",
  /** No final answer yet from the provider; it is being tracked (Addendum: delayed settlement). */
  "payment_delayed",
  "payment_reversed",
  /** Money arrived in one of the user's accounts (incoming notice, or a cash deposit). */
  "money_received",
  /** A rule's automatic transfer went through, or failed. */
  "rule_moved",
  "rule_failed",
  /** An "approve each time" rule prepared a transfer: it waits for the user's confirmation and the provider's prompt. */
  "rule_ready",
  /** A rule decided not to move money this time (daily limit, fee too high). */
  "rule_skipped",
  /** A rule's standing approval expired: it stopped and needs approving again. */
  "rule_suspended",
  /** A saved bill is due soon (the user's own reminder). */
  "bill_due",
  /** FRAUD-001: the account was signed in on another phone. */
  "security_sign_in",
  /** FRAUD-001: sending was paused automatically (declined approvals). */
  "security_paused",
  /** The user's own money reminder is due (pushed only; tapping opens the chat with the request). */
  "money_reminder",
  /** The linked wallet's balance (from the network's own message) went below the person's alert. */
  "low_balance",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** A name, with the masked number that tells it apart from a same-named account. */
export type Named = { name: string | null; masked: string | null };

/**
 * The names a notice shows for the user's account and the other side. When both have the
 * same name ("MTN MoMo" to "MTN MoMo"), each gets its masked number so they can be told apart.
 */
export function tellApart(from: Named, to: Named): { account_name: string | null; counterparty: string | null } {
  const same = from.name !== null && to.name !== null && from.name.trim().toLowerCase() === to.name.trim().toLowerCase();
  const distinct = from.masked !== null && to.masked !== null && from.masked !== to.masked;
  if (!same || !distinct) return { account_name: from.name, counterparty: to.name };
  return { account_name: `${from.name} (${from.masked})`, counterparty: `${to.name} (${to.masked})` };
}

/** The facts a notification carries. Every field is optional; the app words what is there. */
export type NotificationData = {
  transaction_id?: string;
  amount_minor?: number;
  /** Who or what the money went to or came from: a name, biller, bank or agent. */
  counterparty?: string | null;
  /** The user's own account involved, by its name. */
  account_name?: string | null;
  rule_id?: string;
  rule_name?: string;
  /** Why a rule did not move money, or why a payment failed (a short code). */
  reason?: string | null;
  /** A cash deposit or withdrawal at an agent. */
  cash?: "cash_in" | "cash_out";
  /** Provider reference, so a delayed payment can be traced (Addendum: unique reference). */
  reference?: string | null;
  /** Bill reminders: which saved biller, its masked number, and the due date (YYYY-MM-DD). */
  saved_biller_id?: string;
  reference_masked?: string;
  due_date?: string;
  /** Security notices: the device that signed in; when an automatic pause ends. */
  device?: string;
  ends_at?: string | null;
  /** Money reminders: which one, and the request it opens in the chat. */
  reminder_id?: string;
  request?: string;
  /** Low balance: the alert level the person set. */
  min_minor?: number;
};

export type StoredNotification = {
  id: string;
  kind: NotificationKind;
  data: NotificationData;
  createdAt: string;
  readAt: string | null;
};

/** Which kind (if any) a payment's new status should notify. Interim statuses never do. */
export function paymentNotice(status: TransactionStatus, automatic: boolean): NotificationKind | null {
  switch (status) {
    case "successful":
      return automatic ? "rule_moved" : "payment_succeeded";
    case "failed":
      return automatic ? "rule_failed" : "payment_failed";
    case "pending":
    case "unknown":
      return "payment_delayed";
    case "reversed":
      return "payment_reversed";
    default:
      return null;
  }
}

/** Pending and unknown are one "still waiting" notice: a payment going from one to the other notifies once. */
export function paymentDedupeKey(transactionId: string, kind: NotificationKind): string {
  return `tx:${transactionId}:${kind}`;
}
