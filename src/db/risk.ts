/**
 * Risk checks on payments and scam reports (FRAUD-001): incident records.
 * An assessment is never changed; only the user's acknowledgement is added, once.
 */

import type { RiskAssessment, RiskLevel, RiskSignal } from "../risk.js";
import type { Database } from "./database.js";

export type StoredRisk = RiskAssessment & { transactionId: string; assessedAt: string; acknowledgedAt: string | null };
export type FraudReason = "scam_warning" | "pressured" | "unknown_person" | "other";
export type FraudReport = { id: string; transactionId: string | null; reason: FraudReason; createdAt: string; status: "open" | "reviewed" };

type RiskRow = { transaction_id: string; level: RiskLevel; signals_json: string; assessed_at: string; acknowledged_at: string | null };

export class RiskRepository {
  constructor(private readonly db: Database) {}

  record(userId: string, transactionId: string, risk: RiskAssessment, now: Date): void {
    this.db
      .prepare("INSERT INTO risk_assessments (transaction_id, user_id, level, signals_json, assessed_at) VALUES (?, ?, ?, ?, ?)")
      .run(transactionId, userId, risk.level, JSON.stringify(risk.signals), now.toISOString());
  }

  get(transactionId: string): StoredRisk | null {
    // The latest check counts (the amount may have changed since an earlier one).
    const row = this.db.prepare("SELECT * FROM risk_assessments WHERE transaction_id = ? ORDER BY id DESC LIMIT 1").get(transactionId) as RiskRow | undefined;
    return row
      ? { transactionId: row.transaction_id, level: row.level, signals: JSON.parse(row.signals_json) as RiskSignal[], assessedAt: row.assessed_at, acknowledgedAt: row.acknowledged_at }
      : null;
  }

  /** The user said they checked the latest warning. Only the first acknowledgement is kept. */
  acknowledge(transactionId: string, now: Date): void {
    this.db
      .prepare(
        "UPDATE risk_assessments SET acknowledged_at = ? WHERE id = (SELECT MAX(id) FROM risk_assessments WHERE transaction_id = ?) AND acknowledged_at IS NULL",
      )
      .run(now.toISOString(), transactionId);
  }

  report(userId: string, report: { id: string; transactionId: string | null; reason: FraudReason }, now: Date): FraudReport {
    this.db
      .prepare("INSERT INTO fraud_reports (id, user_id, transaction_id, reason, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(report.id, userId, report.transactionId, report.reason, now.toISOString());
    return { ...report, createdAt: now.toISOString(), status: "open" };
  }

  reports(userId: string): FraudReport[] {
    const rows = this.db.prepare("SELECT id, transaction_id, reason, created_at, status FROM fraud_reports WHERE user_id = ? ORDER BY created_at DESC, id DESC").all(userId) as Array<{
      id: string;
      transaction_id: string | null;
      reason: FraudReason;
      created_at: string;
      status: FraudReport["status"];
    }>;
    return rows.map((r) => ({ id: r.id, transactionId: r.transaction_id, reason: r.reason, createdAt: r.created_at, status: r.status }));
  }
}
