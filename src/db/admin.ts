/**
 * ADMIN-001: staff accounts, staff sign-in records, the audit trail, and the
 * read-only views staff work from. Nothing here moves money or touches a
 * customer's credentials; customer phone numbers and recipients are masked.
 */
import { randomUUID } from "node:crypto";
import type { StaffRole } from "../admin/roles.js";
import { maskAccount, parseBankRecipient } from "../banks.js";
import { parseBillRecipient } from "../billers.js";
import { parseCashRecipient } from "../cash.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";

const masked = (e164: string): string => {
  const p = normalizeGhanaPhone(e164);
  return p.ok ? maskPhone(p.phone) : "•••";
};
import type { RiskSignal } from "../risk.js";
import type { Database } from "./database.js";
import type { ReviewKind, ReviewOutcome } from "./risk.js";

export type Staff = { id: string; email: string; name: string; role: StaffRole; createdAt: string; disabledAt: string | null };
type StaffRow = { id: string; email: string; name: string; role: StaffRole; created_at: string; disabled_at: string | null };
const staffOf = (r: StaffRow): Staff => ({ id: r.id, email: r.email, name: r.name, role: r.role, createdAt: r.created_at, disabledAt: r.disabled_at });

export class StaffRepository {
  constructor(private readonly db: Database) {}

  add(staff: { email: string; name: string; role: StaffRole }, now: Date): Staff {
    const id = `ST-${randomUUID()}`;
    this.db.prepare("INSERT INTO staff (id, email, name, role, created_at) VALUES (?, ?, ?, ?, ?)").run(id, staff.email.toLowerCase(), staff.name, staff.role, now.toISOString());
    return this.byId(id)!;
  }

  byId(id: string): Staff | null {
    const row = this.db.prepare("SELECT * FROM staff WHERE id = ?").get(id) as StaffRow | undefined;
    return row ? staffOf(row) : null;
  }

  /** An active staff member with this email. */
  byEmail(email: string): Staff | null {
    const row = this.db.prepare("SELECT * FROM staff WHERE email = ? AND disabled_at IS NULL").get(email.toLowerCase()) as StaffRow | undefined;
    return row ? staffOf(row) : null;
  }

  list(): Staff[] {
    return (this.db.prepare("SELECT * FROM staff ORDER BY created_at, rowid").all() as StaffRow[]).map(staffOf);
  }
}

export type AuditOutcome = "ok" | "denied" | "failed";
export type AuditEntry = { id: number; staffId: string | null; staffName: string | null; action: string; outcome: AuditOutcome; subjectId: string | null; userId: string | null; detail: Record<string, unknown>; at: string };

/** Append-only: the database refuses changes and deletes. */
export class AuditRepository {
  constructor(private readonly db: Database) {}

  record(entry: { staffId: string | null; action: string; outcome: AuditOutcome; subjectId?: string | null; userId?: string | null; detail?: Record<string, unknown> }, now: Date): void {
    this.db
      .prepare("INSERT INTO admin_audit (staff_id, action, outcome, subject_id, user_id, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(entry.staffId, entry.action, entry.outcome, entry.subjectId ?? null, entry.userId ?? null, JSON.stringify(entry.detail ?? {}), now.toISOString());
  }

  /** Newest first. */
  list(limit: number, before?: number): AuditEntry[] {
    const rows = this.db
      .prepare(
        `SELECT a.*, s.name AS staff_name FROM admin_audit a LEFT JOIN staff s ON s.id = a.staff_id
         WHERE (? IS NULL OR a.id < ?) ORDER BY a.id DESC LIMIT ?`,
      )
      .all(before ?? null, before ?? null, limit) as Array<{ id: number; staff_id: string | null; staff_name: string | null; action: string; outcome: AuditOutcome; subject_id: string | null; user_id: string | null; detail: string; at: string }>;
    return rows.map((r) => ({ id: r.id, staffId: r.staff_id, staffName: r.staff_name, action: r.action, outcome: r.outcome, subjectId: r.subject_id, userId: r.user_id, detail: JSON.parse(r.detail) as Record<string, unknown>, at: r.at }));
  }
}

/** A customer, as staff see them: no full phone number. */
/** closedAt: set when the customer closed their account (records are kept for 5 years). */
export type MaskedCustomer = { id: string; name: string; phoneMasked: string | null; language: string; closedAt: string | null };

/** A recipient as staff see it: a masked number, or the kind of payment. */
export function maskRecipient(recipientId: string): string {
  if (recipientId.startsWith("+233")) return masked(recipientId);
  const bank = parseBankRecipient(recipientId);
  if (bank) return `bank · ${bank.bankCode} ${maskAccount(bank.accountNumber)}`;
  const bill = parseBillRecipient(recipientId);
  if (bill) return `bill · ${bill.billerId}`;
  const cash = parseCashRecipient(recipientId);
  if (cash) return `cash · agent ${cash.agentCode}`;
  return "saved contact";
}

export type ReviewSummary = {
  id: string;
  kind: ReviewKind;
  createdAt: string;
  reviewedAt: string | null;
  outcome: ReviewOutcome | null;
  customer: MaskedCustomer;
  /** One line about what was flagged. */
  summary: Record<string, unknown>;
};

export type ReviewDetail = ReviewSummary & {
  /** The customer's recent safety picture (counts only). */
  context: { fraudReports: number; automaticPauses: number; highRiskPayments: number; pausedNow: boolean; signInsLast7Days: number; wrongCodesLast7Days: number };
  /** Earlier decisions on this customer's flags. */
  history: Array<{ id: string; kind: ReviewKind; createdAt: string; outcome: ReviewOutcome | null }>;
};

type FlagRow = { id: string; user_id: string; kind: ReviewKind; subject_id: string; created_at: string; reviewed_at: string | null; outcome: ReviewOutcome | null };

/** Read-only views for the admin portal. */
export class AdminQueries {
  constructor(private readonly db: Database) {}

  customer(userId: string): MaskedCustomer {
    const row = this.db.prepare("SELECT id, display_name, preferred_language, phone_e164, closed_at FROM users WHERE id = ?").get(userId) as
      | { id: string; display_name: string; preferred_language: string; phone_e164: string | null; closed_at: string | null }
      | undefined;
    if (!row) return { id: userId, name: "Unknown", phoneMasked: null, language: "en", closedAt: null };
    return { id: row.id, name: row.display_name, phoneMasked: row.phone_e164 ? masked(row.phone_e164) : null, language: row.preferred_language, closedAt: row.closed_at };
  }

  /** Platform totals for today (Accra is UTC) and the last 7 days: counts only. */
  overview(now: Date) {
    const day = now.toISOString().slice(0, 10);
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
    const count = (sql: string, ...args: Array<string | number>) => (this.db.prepare(sql).get(...args) as { n: number }).n;
    const byStatus = this.db.prepare("SELECT status, COUNT(*) AS n FROM transactions WHERE substr(created_at, 1, 10) = ? GROUP BY status").all(day) as Array<{ status: string; n: number }>;
    const openByKind = this.db.prepare("SELECT kind, COUNT(*) AS n FROM review_flags WHERE reviewed_at IS NULL GROUP BY kind").all() as Array<{ kind: ReviewKind; n: number }>;
    const iso = now.toISOString();
    return {
      customers: count("SELECT COUNT(*) AS n FROM users"),
      paymentsToday: Object.fromEntries(byStatus.map((r) => [r.status, r.n])) as Record<string, number>,
      openReviews: { fraud_report: 0, automatic_pause: 0, high_risk_payment: 0, ...Object.fromEntries(openByKind.map((r) => [r.kind, r.n])) } as Record<ReviewKind, number>,
      pausedNow: count("SELECT COUNT(DISTINCT user_id) AS n FROM sending_pauses WHERE lifted_at IS NULL AND started_at <= ? AND (ends_at IS NULL OR ends_at > ?)", iso, iso),
      scamReportsLast7Days: count("SELECT COUNT(*) AS n FROM fraud_reports WHERE created_at >= ?", week),
      openSupportCases: count("SELECT COUNT(*) AS n FROM support_tickets WHERE status <> 'resolved'"),
      highRiskWarningsLast7Days: count("SELECT COUNT(DISTINCT transaction_id) AS n FROM risk_assessments WHERE level = 'high' AND assessed_at >= ?", week),
    };
  }

  private summaryOf(flag: FlagRow): Record<string, unknown> {
    if (flag.kind === "fraud_report") {
      const r = this.db.prepare("SELECT reason, channel, transaction_id FROM fraud_reports WHERE id = ?").get(flag.subject_id) as
        | { reason: string; channel: string; transaction_id: string | null }
        | undefined;
      return r ? { reason: r.reason, channel: r.channel, ...(r.transaction_id ? this.payment(r.transaction_id) : {}) } : {};
    }
    if (flag.kind === "automatic_pause") {
      const p = this.db.prepare("SELECT reason, started_at, ends_at, lifted_at, lifted_by FROM sending_pauses WHERE id = ?").get(flag.subject_id) as
        | { reason: string; started_at: string; ends_at: string | null; lifted_at: string | null; lifted_by: string | null }
        | undefined;
      return p ? { reason: p.reason, startedAt: p.started_at, endsAt: p.ends_at, liftedAt: p.lifted_at, liftedBy: p.lifted_by } : {};
    }
    return this.payment(flag.subject_id);
  }

  /** A payment, masked: amount, status, a masked recipient and the warning's reasons. */
  private payment(transactionId: string): Record<string, unknown> {
    const t = this.db.prepare("SELECT status, amount_minor, recipient_id, created_at FROM transactions WHERE id = ?").get(transactionId) as
      | { status: string; amount_minor: number; recipient_id: string; created_at: string }
      | undefined;
    if (!t) return {};
    const risk = this.db.prepare("SELECT level, signals_json, acknowledged_at FROM risk_assessments WHERE transaction_id = ? ORDER BY id DESC LIMIT 1").get(transactionId) as
      | { level: string; signals_json: string; acknowledged_at: string | null }
      | undefined;
    return {
      transactionId,
      amount: t.amount_minor,
      status: t.status,
      recipient: maskRecipient(t.recipient_id),
      paymentAt: t.created_at,
      ...(risk ? { riskLevel: risk.level, signals: (JSON.parse(risk.signals_json) as RiskSignal[]).map((s) => s.code), acknowledged: risk.acknowledged_at !== null } : {}),
    };
  }

  private flagView(flag: FlagRow): ReviewSummary {
    return { id: flag.id, kind: flag.kind, createdAt: flag.created_at, reviewedAt: flag.reviewed_at, outcome: flag.outcome, customer: this.customer(flag.user_id), summary: this.summaryOf(flag) };
  }

  /** Open flags oldest first; reviewed ones newest first. */
  reviews(status: "open" | "reviewed", limit = 100): ReviewSummary[] {
    const rows = this.db
      .prepare(
        status === "open"
          ? "SELECT * FROM review_flags WHERE reviewed_at IS NULL ORDER BY created_at, rowid LIMIT ?"
          : "SELECT * FROM review_flags WHERE reviewed_at IS NOT NULL ORDER BY reviewed_at DESC, rowid DESC LIMIT ?",
      )
      .all(limit) as FlagRow[];
    return rows.map((r) => this.flagView(r));
  }

  flag(flagId: string): FlagRow | null {
    return (this.db.prepare("SELECT * FROM review_flags WHERE id = ?").get(flagId) as FlagRow | undefined) ?? null;
  }

  review(flagId: string, now: Date): ReviewDetail | null {
    const flag = this.flag(flagId);
    if (!flag) return null;
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
    const iso = now.toISOString();
    const n = (sql: string, ...args: string[]) => (this.db.prepare(sql).get(...args) as { n: number }).n;
    const u = flag.user_id;
    const history = this.db.prepare("SELECT id, kind, created_at, outcome FROM review_flags WHERE user_id = ? AND id != ? ORDER BY created_at DESC, rowid DESC LIMIT 10").all(u, flagId) as Array<{
      id: string; kind: ReviewKind; created_at: string; outcome: ReviewOutcome | null;
    }>;
    return {
      ...this.flagView(flag),
      context: {
        fraudReports: n("SELECT COUNT(*) AS n FROM fraud_reports WHERE user_id = ?", u),
        automaticPauses: n("SELECT COUNT(*) AS n FROM sending_pauses WHERE user_id = ? AND kind = 'automatic'", u),
        highRiskPayments: n("SELECT COUNT(DISTINCT transaction_id) AS n FROM risk_assessments WHERE user_id = ? AND level = 'high'", u),
        pausedNow: n("SELECT COUNT(*) AS n FROM sending_pauses WHERE user_id = ? AND lifted_at IS NULL AND started_at <= ? AND (ends_at IS NULL OR ends_at > ?)", u, iso, iso) > 0,
        signInsLast7Days: n("SELECT COUNT(*) AS n FROM security_events WHERE user_id = ? AND kind = 'signed_in' AND at >= ?", u, week),
        wrongCodesLast7Days: n("SELECT COUNT(*) AS n FROM security_events e JOIN users x ON x.phone_e164 = e.phone_e164 WHERE x.id = ? AND e.kind = 'code_wrong' AND e.at >= ?", u, week),
      },
      history: history.map((h) => ({ id: h.id, kind: h.kind, createdAt: h.created_at, outcome: h.outcome })),
    };
  }
}
