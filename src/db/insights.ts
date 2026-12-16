/**
 * Statement lines and category corrections for Insights (INS-001).
 *
 * Statement lines are what an account's own history shows that the app didn't
 * start: money received, and (for the demo user) DEMO history. They are never
 * changed or deleted. Payments made in the app are read from transactions.
 * A category correction is the user's own label; it can be changed or removed.
 */

import type { InsightCategory, Movement } from "../insights.js";
import { pesewas } from "../money.js";
import type { Database } from "./database.js";

type LineRow = {
  id: string;
  account_id: string;
  account_name: string | null;
  at: string;
  direction: Movement["direction"];
  amount_minor: number;
  fee_minor: number;
  counterparty: string | null;
  kind: Movement["kind"];
  bill_category: string | null;
  status: Movement["status"];
  suggested: InsightCategory | null;
  demo: number;
};

export class InsightsRepository {
  constructor(private readonly db: Database) {}

  /** Statement lines as movements (ID prefixed "st-"), oldest first. */
  statementLines(userId: string): Movement[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, a.display_name AS account_name FROM statement_lines s LEFT JOIN financial_accounts a ON a.id = s.account_id
         WHERE s.user_id = ? ORDER BY s.at, s.id`,
      )
      .all(userId) as LineRow[];
    return rows.map((r) => ({
      id: `st-${r.id}`,
      at: r.at,
      direction: r.direction,
      amount: pesewas(r.amount_minor),
      fee: pesewas(r.fee_minor),
      accountId: r.account_id,
      accountName: r.account_name ?? "—",
      counterparty: r.counterparty,
      kind: r.kind,
      billCategory: r.bill_category,
      status: r.status,
      suggested: r.suggested,
      demo: r.demo === 1,
    }));
  }

  /** Save a statement line once; a repeat of the same ID is ignored. */
  addLine(userId: string, m: Movement, source: "demo" | "incoming"): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO statement_lines (id, user_id, account_id, at, direction, amount_minor, fee_minor, counterparty, kind, bill_category, status, suggested, demo, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(m.id, userId, m.accountId, m.at, m.direction, m.amount, m.fee, m.counterparty, m.kind, m.billCategory, m.status, m.suggested, m.demo ? 1 : 0, source);
  }

  hasLines(userId: string): boolean {
    return this.db.prepare("SELECT 1 FROM statement_lines WHERE user_id = ? LIMIT 1").get(userId) !== undefined;
  }

  corrections(userId: string): Map<string, InsightCategory> {
    const rows = this.db.prepare("SELECT movement_id, category FROM insight_corrections WHERE user_id = ?").all(userId) as Array<{ movement_id: string; category: InsightCategory }>;
    return new Map(rows.map((r) => [r.movement_id, r.category]));
  }

  /** null removes the correction, so the rules decide again. */
  setCorrection(userId: string, movementId: string, category: InsightCategory | null, now: Date): void {
    if (category === null) {
      this.db.prepare("DELETE FROM insight_corrections WHERE user_id = ? AND movement_id = ?").run(userId, movementId);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO insight_corrections (user_id, movement_id, category, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, movement_id) DO UPDATE SET category = excluded.category, updated_at = excluded.updated_at`,
      )
      .run(userId, movementId, category, now.toISOString());
  }
}
