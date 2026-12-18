/**
 * Closing a customer account (decision 12, docs/RETENTION.md).
 *
 * At once: sign-in stops on every phone, automatic transfers stop, linked accounts are
 * disconnected, business staff lose access, and alerts, push, saved bills and reminders are
 * removed. Spending corrections and DEMO statement lines are deleted too (the policy allows up
 * to 30 days; we don't wait). Money, identity, fraud, complaint and audit records are kept for
 * 5 years under the Anti-Money Laundering Act, 2020 (Act 1044) s.32, and money received counts
 * as a money record; the daily retention job then removes the name and phone number.
 *
 * Nothing here talks to a provider: money already with a provider stays there, and the customer
 * keeps their mobile money or bank account. A payment still in progress blocks closure, so no
 * payment is left without anyone to tell.
 */

import { inTransaction, type Database } from "./database.js";

/** Payments that may still move money, or are waiting for the provider to say what happened. */
export const PAYMENT_IN_PROGRESS = ["awaiting_authentication", "authorised", "submitted", "processing", "pending", "unknown"] as const;

export type CloseResult =
  | { closed: true; closedAt: string; counts: Record<string, number> }
  | { closed: false; reason: "not_found" | "already_closed" | "payments_in_progress"; paymentsInProgress?: number };

export function closeAccount(db: Database, userId: string, now: Date = new Date()): CloseResult {
  const at = now.toISOString();
  return inTransaction(db, (): CloseResult => {
    const user = db.prepare("SELECT closed_at FROM users WHERE id = ?").get(userId) as { closed_at: string | null } | undefined;
    if (!user) return { closed: false, reason: "not_found" };
    if (user.closed_at) return { closed: false, reason: "already_closed" };
    const marks = PAYMENT_IN_PROGRESS.map(() => "?").join(", ");
    const inProgress = Number(
      (db.prepare(`SELECT count(*) AS n FROM transactions WHERE user_id = ? AND status IN (${marks})`).get(userId, ...PAYMENT_IN_PROGRESS) as { n: number }).n,
    );
    if (inProgress > 0) return { closed: false, reason: "payments_in_progress", paymentsInProgress: inProgress };

    const run = (sql: string, ...args: Array<string | null>) => Number(db.prepare(sql).run(...args).changes);
    const counts: Record<string, number> = {
      sessions_ended: run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", at, userId),
      rules_stopped: run(
        "UPDATE automation_rules SET deleted_at = ?, status = CASE WHEN status = 'active' THEN 'paused' ELSE status END, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL",
        at,
        at,
        userId,
      ),
      accounts_disconnected: run("UPDATE financial_accounts SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", at, userId),
      link_requests_finished: run("UPDATE account_link_requests SET status = 'finished' WHERE user_id = ? AND status IN ('waiting', 'approved')", userId),
      business_staff_removed: run(
        "UPDATE business_members SET removed_at = ? WHERE removed_at IS NULL AND business_id IN (SELECT id FROM businesses WHERE user_id = ?)",
        at,
        userId,
      ),
      push_removed: run("DELETE FROM push_subscriptions WHERE user_id = ?", userId),
      reminders_removed: run("DELETE FROM bill_reminders WHERE user_id = ?", userId),
      saved_bills_removed: run("DELETE FROM saved_billers WHERE user_id = ?", userId),
      alerts_removed: run("DELETE FROM notifications WHERE user_id = ?", userId),
      corrections_removed: run("DELETE FROM insight_corrections WHERE user_id = ?", userId),
      feature_use_removed: run("DELETE FROM feature_use WHERE user_id = ?", userId),
    };
    // Closed first: the database only lets DEMO statement lines of a closed account be deleted.
    run("UPDATE users SET closed_at = ?, default_account_id = NULL WHERE id = ?", at, userId);
    counts.demo_statement_lines_removed = run("DELETE FROM statement_lines WHERE user_id = ? AND source = 'demo'", userId);
    db.prepare("INSERT INTO admin_audit (staff_id, action, outcome, user_id, detail, at) VALUES (NULL, 'account_closed', 'ok', ?, ?, ?)").run(
      userId,
      JSON.stringify(counts),
      at,
    );
    return { closed: true, closedAt: at, counts };
  });
}
