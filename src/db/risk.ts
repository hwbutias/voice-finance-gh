/**
 * Risk checks on payments and scam reports (FRAUD-001): incident records.
 * An assessment is never changed; only the user's acknowledgement is added, once.
 */

import { randomUUID } from "node:crypto";
import { DECLINE_MINUTES, type Pause, type RiskAssessment, type RiskLevel, type RiskSignal, type SecurityContext } from "../risk.js";
import type { Database } from "./database.js";

export type StoredRisk = RiskAssessment & { transactionId: string; assessedAt: string; acknowledgedAt: string | null };
export const FRAUD_REASONS = ["scam_warning", "pressured", "unknown_person", "account_misuse", "other"] as const;
export type FraudReason = (typeof FRAUD_REASONS)[number];
export type FraudChannel = "payment" | "safety_screen";
export type FraudReport = { id: string; transactionId: string | null; reason: FraudReason; channel: FraudChannel; createdAt: string; status: "open" | "reviewed" };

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

  /** A report always goes to the review queue. */
  report(userId: string, report: { id: string; transactionId: string | null; reason: FraudReason; channel?: FraudChannel }, now: Date): FraudReport {
    const channel = report.channel ?? "payment";
    this.db
      .prepare("INSERT INTO fraud_reports (id, user_id, transaction_id, reason, channel, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(report.id, userId, report.transactionId, report.reason, channel, now.toISOString());
    new ReviewRepository(this.db).flag(userId, "fraud_report", report.id, now);
    return { id: report.id, transactionId: report.transactionId, reason: report.reason, channel, createdAt: now.toISOString(), status: "open" };
  }

  reports(userId: string): FraudReport[] {
    const rows = this.db.prepare("SELECT id, transaction_id, reason, channel, created_at, status FROM fraud_reports WHERE user_id = ? ORDER BY created_at DESC, rowid DESC").all(userId) as Array<{
      id: string;
      transaction_id: string | null;
      reason: FraudReason;
      channel: FraudChannel;
      created_at: string;
      status: FraudReport["status"];
    }>;
    return rows.map((r) => ({ id: r.id, transactionId: r.transaction_id, reason: r.reason, channel: r.channel, createdAt: r.created_at, status: r.status }));
  }
}

type PauseRow = { id: string; kind: Pause["kind"]; reason: Pause["reason"]; started_at: string; ends_at: string | null };
const pauseOf = (r: PauseRow): Pause => ({ id: r.id, kind: r.kind, reason: r.reason, startedAt: r.started_at, endsAt: r.ends_at });

/**
 * Pauses on sending money (FRAUD-001: temporary restrictions). While one is
 * active, no new payment can be prepared, confirmed or approved. Receiving
 * money, balances and history still work.
 */
export class PauseRepository {
  constructor(private readonly db: Database) {}

  /** The pause in force now, if any (an automatic one first: the user can't lift it). */
  active(userId: string, now: Date): Pause | null {
    const row = this.db
      .prepare(
        `SELECT id, kind, reason, started_at, ends_at FROM sending_pauses
         WHERE user_id = ? AND lifted_at IS NULL AND started_at <= ? AND (ends_at IS NULL OR ends_at > ?)
         ORDER BY kind = 'automatic' DESC, started_at DESC LIMIT 1`,
      )
      .get(userId, now.toISOString(), now.toISOString()) as PauseRow | undefined;
    return row ? pauseOf(row) : null;
  }

  start(userId: string, pause: { kind: Pause["kind"]; reason: Pause["reason"]; endsAt: string | null }, now: Date): Pause {
    const id = `PZ-${randomUUID()}`;
    this.db
      .prepare("INSERT INTO sending_pauses (id, user_id, kind, reason, started_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, userId, pause.kind, pause.reason, now.toISOString(), pause.endsAt);
    if (pause.kind === "automatic") new ReviewRepository(this.db).flag(userId, "automatic_pause", id, now);
    return { id, kind: pause.kind, reason: pause.reason, startedAt: now.toISOString(), endsAt: pause.endsAt };
  }

  /** End a pause early. The user may lift only their own; an automatic one waits for its end or a reviewer. */
  lift(userId: string, id: string, by: "user" | "review", now: Date): boolean {
    const kinds = by === "user" ? "('self')" : "('self', 'automatic')";
    return (
      Number(
        this.db
          .prepare(`UPDATE sending_pauses SET lifted_at = ?, lifted_by = ? WHERE id = ? AND user_id = ? AND lifted_at IS NULL AND kind IN ${kinds}`)
          .run(now.toISOString(), by, id, userId).changes,
      ) === 1
    );
  }
}

/** Sign-in records and what they say about the device a request comes from. */
export class SecurityRepository {
  constructor(private readonly db: Database) {}

  codeWrong(phoneE164: string, now: Date): void {
    this.db.prepare("INSERT INTO security_events (phone_e164, kind, at) VALUES (?, 'code_wrong', ?)").run(phoneE164, now.toISOString());
  }

  signedIn(userId: string, phoneE164: string, sessionId: string, now: Date): void {
    this.db.prepare("INSERT INTO security_events (phone_e164, user_id, kind, session_id, at) VALUES (?, ?, 'signed_in', ?, ?)").run(phoneE164, userId, sessionId, now.toISOString());
  }

  /** Declined approvals on the provider's prompt in the last DECLINE_MINUTES. */
  recentDeclines(userId: string, now: Date): number {
    const since = new Date(now.getTime() - DECLINE_MINUTES * 60_000).toISOString();
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM transaction_events e JOIN transactions t ON t.id = e.transaction_id
         WHERE t.user_id = ? AND e.event = 'authorisation_declined' AND e.at > ?`,
      )
      .get(userId, since) as { n: number };
    return row.n;
  }

  /**
   * The signs for one signed-in device (sessionId null: a development token, no device).
   * A device is "new" if the user had signed in somewhere else before it.
   */
  context(userId: string, sessionId: string | null, now: Date): SecurityContext {
    const declines = this.recentDeclines(userId, now);
    if (!sessionId) return { newDeviceHours: null, failedSignIns: 0, declines };
    const session = this.db.prepare("SELECT created_at FROM sessions WHERE id = ? AND user_id = ?").get(sessionId, userId) as { created_at: string } | undefined;
    if (!session) return { newDeviceHours: null, failedSignIns: 0, declines };
    const earlier = this.db.prepare("SELECT 1 FROM sessions WHERE user_id = ? AND id <> ? AND created_at < ? LIMIT 1").get(userId, sessionId, session.created_at);
    const phone = this.db.prepare("SELECT phone_e164 FROM users WHERE id = ?").get(userId) as { phone_e164: string | null } | undefined;
    const hourBefore = new Date(Date.parse(session.created_at) - 3_600_000).toISOString();
    const failed = phone?.phone_e164
      ? (this.db
          .prepare("SELECT COUNT(*) AS n FROM security_events WHERE phone_e164 = ? AND kind = 'code_wrong' AND at >= ? AND at <= ?")
          .get(phone.phone_e164, hourBefore, session.created_at) as { n: number }).n
      : 0;
    return {
      newDeviceHours: earlier ? Math.floor((now.getTime() - Date.parse(session.created_at)) / 3_600_000) : null,
      failedSignIns: failed,
      declines,
    };
  }
}

export type ReviewKind = "fraud_report" | "automatic_pause" | "high_risk_payment";
export type ReviewOutcome = "no_action" | "contacted_user" | "pause_lifted" | "escalated";
export type ReviewFlag = { id: string; userId: string; kind: ReviewKind; subjectId: string; createdAt: string; reviewedAt: string | null; outcome: ReviewOutcome | null };

/**
 * FRAUD-001 "flag for authorised review": scam reports, automatic pauses and
 * high-risk payments the user went ahead with. Reviewers work from this queue
 * (their screens come with the admin portal, ADMIN-001). A flag is reviewed once.
 */
export class ReviewRepository {
  constructor(private readonly db: Database) {}

  flag(userId: string, kind: ReviewKind, subjectId: string, now: Date): void {
    this.db
      .prepare("INSERT INTO review_flags (id, user_id, kind, subject_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (kind, subject_id) DO NOTHING")
      .run(`RF-${randomUUID()}`, userId, kind, subjectId, now.toISOString());
  }

  /** Waiting for review, oldest first. */
  open(): ReviewFlag[] {
    const rows = this.db.prepare("SELECT * FROM review_flags WHERE reviewed_at IS NULL ORDER BY created_at, rowid").all() as Array<{
      id: string; user_id: string; kind: ReviewKind; subject_id: string; created_at: string; reviewed_at: string | null; outcome: ReviewOutcome | null;
    }>;
    return rows.map((r) => ({ id: r.id, userId: r.user_id, kind: r.kind, subjectId: r.subject_id, createdAt: r.created_at, reviewedAt: r.reviewed_at, outcome: r.outcome }));
  }

  /** Record a reviewer's decision. "pause_lifted" also lifts an automatic pause; a report is marked reviewed. */
  review(flagId: string, outcome: ReviewOutcome, now: Date): boolean {
    const flag = this.db.prepare("SELECT user_id, kind, subject_id FROM review_flags WHERE id = ? AND reviewed_at IS NULL").get(flagId) as
      | { user_id: string; kind: ReviewKind; subject_id: string }
      | undefined;
    if (!flag) return false;
    if (outcome === "pause_lifted") {
      if (flag.kind !== "automatic_pause") return false;
      new PauseRepository(this.db).lift(flag.user_id, flag.subject_id, "review", now);
    }
    if (flag.kind === "fraud_report") this.db.prepare("UPDATE fraud_reports SET status = 'reviewed' WHERE id = ?").run(flag.subject_id);
    this.db.prepare("UPDATE review_flags SET reviewed_at = ?, outcome = ? WHERE id = ?").run(now.toISOString(), outcome, flagId);
    return true;
  }
}
