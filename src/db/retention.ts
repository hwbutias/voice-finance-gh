/**
 * Data retention (decision 12, docs/RETENTION.md): delete what has passed its period.
 *
 * Only the short-lived groups are deleted here. Money, identity, fraud, complaint and audit
 * records are kept for at least five years (Anti-Money Laundering Act, 2020, s.32) and nothing
 * in those groups is touched by this job. Each run writes one audit line with counts only.
 */

import { inTransaction, type Database } from "./database.js";

const DAY = 86_400_000;

/** What is deleted, and after how long. Timestamps are ISO strings, so they compare as text. */
export const RETENTION_RULES = [
  { name: "sign_in_codes", days: 1, sql: "DELETE FROM sign_in_codes WHERE expires_at < ?" },
  { name: "staff_codes", days: 1, sql: "DELETE FROM staff_codes WHERE expires_at < ?" },
  { name: "sign_in_code_sends", days: 30, sql: "DELETE FROM sign_in_code_sends WHERE at < ?" },
  // A session ends when it's signed out (revoked) or expires, whichever comes first.
  { name: "sessions", days: 90, sql: "DELETE FROM sessions WHERE min(expires_at, coalesce(revoked_at, expires_at)) < ?" },
  { name: "staff_sessions", days: 90, sql: "DELETE FROM staff_sessions WHERE min(expires_at, coalesce(revoked_at, expires_at)) < ?" },
  { name: "push_subscriptions", days: 90, sql: "DELETE FROM push_subscriptions WHERE coalesce(last_seen_at, created_at) < ?" },
  { name: "automation_processed_events", days: 90, sql: "DELETE FROM automation_processed_events WHERE processed_at < ?" },
  { name: "notifications", days: 365, sql: "DELETE FROM notifications WHERE created_at < ?" },
  { name: "assistant_events", days: 365, sql: "DELETE FROM assistant_events WHERE at < ?" },
  { name: "feature_use", days: 365, sql: "DELETE FROM feature_use WHERE day < substr(?, 1, 10)" },
  // Five years after an account is closed, its name and phone number are removed. The money,
  // fraud and complaint records stay linked to an id that no longer says who it was.
  {
    name: "closed_account_identity",
    days: 1826,
    sql: "UPDATE users SET phone_e164 = NULL, display_name = '' WHERE closed_at < ? AND (phone_e164 IS NOT NULL OR display_name <> '')",
  },
] as const;

export type RetentionCounts = Record<(typeof RETENTION_RULES)[number]["name"], number>;

/** Delete everything past its period, in one transaction, and record the counts (never what was deleted). */
export function runRetention(db: Database, now: Date = new Date()): RetentionCounts {
  const counts = {} as RetentionCounts;
  inTransaction(db, () => {
    for (const rule of RETENTION_RULES) {
      const cutoff = new Date(now.getTime() - rule.days * DAY).toISOString();
      counts[rule.name] = Number(db.prepare(rule.sql).run(cutoff).changes);
    }
    db.prepare("INSERT INTO admin_audit (staff_id, action, outcome, detail, at) VALUES (NULL, 'retention_cleanup', 'ok', ?, ?)").run(JSON.stringify(counts), now.toISOString());
  });
  return counts;
}

/** Run now and then once a day. The timer doesn't keep the process alive. */
export function scheduleRetention(db: Database, log: (line: string) => void = console.log): () => void {
  const run = () => {
    try {
      const counts = runRetention(db);
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (total > 0) log(`Data retention: removed ${total} expired records.`);
    } catch (error) {
      log(`Data retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  run();
  const timer = setInterval(run, DAY);
  timer.unref();
  return () => clearInterval(timer);
}
