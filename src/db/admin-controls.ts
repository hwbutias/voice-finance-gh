/**
 * ADMIN-001 part 3b: feature switches, service notices, the compliance register
 * and report, and staff changes. Every change keeps who made it, when and why,
 * in an append-only history; none of it moves money or touches credentials.
 */
import { randomUUID } from "node:crypto";
import { COMPLIANCE_ITEM_KEYS, COMPLIANCE_ITEMS, FEATURE_FLAG_KEYS, FEATURE_FLAGS, type ComplianceItemKey, type ComplianceStatus, type FeatureFlag, type FeatureFlagKey } from "../admin/controls.js";
import type { StaffRole } from "../admin/roles.js";
import { inTransaction, type Database } from "./database.js";
import { DISPUTE_REASONS } from "./admin-support.js";

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Feature switches

export class FeatureFlags {
  constructor(private readonly db: Database) {}

  isOn(key: FeatureFlagKey): boolean {
    const flag: FeatureFlag = FEATURE_FLAGS[key];
    if (flag.locked) return false;
    const row = this.db.prepare("SELECT enabled FROM feature_flags WHERE key = ?").get(key) as { enabled: number } | undefined;
    return row ? row.enabled === 1 : flag.defaultOn;
  }

  list() {
    return FEATURE_FLAG_KEYS.map((key) => {
      const flag: FeatureFlag = FEATURE_FLAGS[key];
      const row = this.db.prepare("SELECT f.updated_at, s.name FROM feature_flags f JOIN staff s ON s.id = f.updated_by WHERE f.key = ?").get(key) as
        | { updated_at: string; name: string }
        | undefined;
      return { key, label: flag.label, description: flag.description, locked: flag.locked ?? null, on: this.isOn(key), defaultOn: flag.defaultOn, changedBy: row?.name ?? null, changedAt: row?.updated_at ?? null };
    });
  }

  history(limit = 50) {
    return (
      this.db
        .prepare("SELECT c.id, c.key, c.enabled, c.reason, c.at, s.name FROM feature_flag_changes c JOIN staff s ON s.id = c.staff_id ORDER BY c.id DESC LIMIT ?")
        .all(limit) as Array<{ id: number; key: string; enabled: number; reason: string; at: string; name: string }>
    ).map((r) => ({ id: r.id, key: r.key, on: r.enabled === 1, reason: r.reason, by: r.name, at: r.at }));
  }

  set(key: FeatureFlagKey, on: boolean, reason: string, staffId: string, at: Date): "ok" | "locked" | "unchanged" {
    if ((FEATURE_FLAGS[key] as FeatureFlag).locked) return "locked";
    if (this.isOn(key) === on) return "unchanged";
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO feature_flags (key, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        )
        .run(key, on ? 1 : 0, staffId, at.toISOString());
      this.db.prepare("INSERT INTO feature_flag_changes (key, enabled, reason, staff_id, at) VALUES (?, ?, ?, ?, ?)").run(key, on ? 1 : 0, reason, staffId, at.toISOString());
    });
    return "ok";
  }
}

// ---------------------------------------------------------------------------
// Service notices

export type NoticeInput = { titleEn: string; bodyEn: string; titleTw: string | null; bodyTw: string | null; providerId: string | null; days: number };
export type NoticeState = "draft" | "live" | "ended" | "withdrawn";

type NoticeRow = {
  id: string;
  title_en: string;
  body_en: string;
  title_tw: string | null;
  body_tw: string | null;
  provider_id: string | null;
  days: number;
  created_by: string;
  created_at: string;
  published_by: string | null;
  published_at: string | null;
  expires_at: string | null;
  withdrawn_by: string | null;
  withdrawn_at: string | null;
  author: string;
  publisher: string | null;
  withdrawer: string | null;
};

const noticeState = (r: Pick<NoticeRow, "published_at" | "expires_at" | "withdrawn_at">, now: Date): NoticeState =>
  r.withdrawn_at ? "withdrawn" : !r.published_at ? "draft" : r.expires_at! > now.toISOString() ? "live" : "ended";

export class ServiceNotices {
  constructor(private readonly db: Database) {}

  private rows(where: string, ...args: string[]): NoticeRow[] {
    return this.db
      .prepare(
        `SELECT n.*, a.name AS author, p.name AS publisher, w.name AS withdrawer FROM service_notices n
         JOIN staff a ON a.id = n.created_by LEFT JOIN staff p ON p.id = n.published_by LEFT JOIN staff w ON w.id = n.withdrawn_by
         ${where} ORDER BY n.created_at DESC, n.rowid DESC LIMIT 100`,
      )
      .all(...args) as NoticeRow[];
  }

  private view(r: NoticeRow, now: Date) {
    return {
      id: r.id,
      state: noticeState(r, now),
      titleEn: r.title_en,
      bodyEn: r.body_en,
      titleTw: r.title_tw,
      bodyTw: r.body_tw,
      providerId: r.provider_id,
      days: r.days,
      createdBy: { id: r.created_by, name: r.author },
      createdAt: r.created_at,
      publishedBy: r.publisher,
      publishedAt: r.published_at,
      endsAt: r.expires_at,
      withdrawnBy: r.withdrawer,
      withdrawnAt: r.withdrawn_at,
    };
  }

  list(now: Date) {
    return this.rows("").map((r) => this.view(r, now));
  }

  get(id: string, now: Date) {
    const row = this.rows("WHERE n.id = ?", id)[0];
    return row ? this.view(row, now) : null;
  }

  create(input: NoticeInput, staffId: string, at: Date) {
    const id = `NOTICE-${randomUUID().slice(0, 8).toUpperCase()}`;
    this.db
      .prepare("INSERT INTO service_notices (id, title_en, body_en, title_tw, body_tw, provider_id, days, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, input.titleEn, input.bodyEn, input.titleTw, input.bodyTw, input.providerId, input.days, staffId, at.toISOString());
    return this.get(id, at)!;
  }

  /** Four eyes: the author can't publish their own notice. */
  publish(id: string, staffId: string, at: Date): "ok" | "not_found" | "same_person" | "not_draft" {
    const notice = this.get(id, at);
    if (!notice) return "not_found";
    if (notice.state !== "draft") return "not_draft";
    if (notice.createdBy.id === staffId) return "same_person";
    this.db
      .prepare("UPDATE service_notices SET published_by = ?, published_at = ?, expires_at = ? WHERE id = ?")
      .run(staffId, at.toISOString(), new Date(at.getTime() + notice.days * DAY_MS).toISOString(), id);
    return "ok";
  }

  /** A draft or a live notice can be withdrawn (it then disappears from the app). */
  withdraw(id: string, staffId: string, at: Date): "ok" | "not_found" | "closed" {
    const notice = this.get(id, at);
    if (!notice) return "not_found";
    if (notice.state === "withdrawn" || notice.state === "ended") return "closed";
    this.db.prepare("UPDATE service_notices SET withdrawn_by = ?, withdrawn_at = ? WHERE id = ?").run(staffId, at.toISOString(), id);
    return "ok";
  }

  /** What a customer sees now: live notices for everyone, or for a provider they have linked. */
  activeFor(userId: string, now: Date) {
    const rows = this.db
      .prepare(
        `SELECT id, title_en, body_en, title_tw, body_tw, provider_id, published_at FROM service_notices
         WHERE published_at IS NOT NULL AND withdrawn_at IS NULL AND expires_at > ?
           AND (provider_id IS NULL OR EXISTS (SELECT 1 FROM financial_accounts a WHERE a.user_id = ? AND a.provider_id = service_notices.provider_id AND a.revoked_at IS NULL))
         ORDER BY published_at DESC`,
      )
      .all(now.toISOString(), userId) as Array<{ id: string; title_en: string; body_en: string; title_tw: string | null; body_tw: string | null; provider_id: string | null; published_at: string }>;
    return rows.map((r) => ({ id: r.id, title: { en: r.title_en, tw: r.title_tw }, body: { en: r.body_en, tw: r.body_tw }, provider_id: r.provider_id, published_at: r.published_at }));
  }
}

// ---------------------------------------------------------------------------
// Compliance

export class ComplianceRecords {
  constructor(private readonly db: Database) {}

  register() {
    const rows = this.db.prepare("SELECT c.*, s.name FROM compliance_items c JOIN staff s ON s.id = c.updated_by").all() as Array<{
      key: string;
      status: ComplianceStatus;
      note: string;
      updated_at: string;
      name: string;
    }>;
    const history = this.db
      .prepare("SELECT h.key, h.status, h.note, h.at, s.name FROM compliance_item_history h JOIN staff s ON s.id = h.staff_id ORDER BY h.id DESC")
      .all() as Array<{ key: string; status: ComplianceStatus; note: string; at: string; name: string }>;
    return COMPLIANCE_ITEM_KEYS.map((key) => {
      const row = rows.find((r) => r.key === key);
      return {
        key,
        label: COMPLIANCE_ITEMS[key],
        status: row?.status ?? ("not_started" as ComplianceStatus),
        note: row?.note ?? null,
        updatedBy: row?.name ?? null,
        updatedAt: row?.updated_at ?? null,
        history: history.filter((h) => h.key === key).map((h) => ({ status: h.status, note: h.note, by: h.name, at: h.at })),
      };
    });
  }

  update(key: ComplianceItemKey, status: ComplianceStatus, note: string, staffId: string, at: Date): void {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO compliance_items (key, status, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET status = excluded.status, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        )
        .run(key, status, note, staffId, at.toISOString());
      this.db.prepare("INSERT INTO compliance_item_history (key, status, note, staff_id, at) VALUES (?, ?, ?, ?, ?)").run(key, status, note, staffId, at.toISOString());
    });
  }

  /** Customers' permissions to providers: account access consents and automatic-transfer mandates (counts only). */
  consents(now: Date) {
    const t = now.toISOString();
    const soon = new Date(now.getTime() + 30 * DAY_MS).toISOString();
    const one = (sql: string, ...args: string[]) => (this.db.prepare(sql).get(...args) as { n: number }).n;
    return {
      accounts: {
        active: one("SELECT COUNT(*) AS n FROM financial_accounts WHERE revoked_at IS NULL AND (consent_expires_at IS NULL OR consent_expires_at > ?)", t),
        expiringIn30Days: one("SELECT COUNT(*) AS n FROM financial_accounts WHERE revoked_at IS NULL AND consent_expires_at > ? AND consent_expires_at <= ?", t, soon),
        expired: one("SELECT COUNT(*) AS n FROM financial_accounts WHERE revoked_at IS NULL AND consent_expires_at <= ?", t),
        revokedByCustomer: one("SELECT COUNT(*) AS n FROM financial_accounts WHERE revoked_at IS NOT NULL"),
      },
      mandates: {
        active: one("SELECT COUNT(*) AS n FROM automation_rules WHERE deleted_at IS NULL AND status = 'active' AND mandate_expires_at > ?", t),
        expiringIn30Days: one("SELECT COUNT(*) AS n FROM automation_rules WHERE deleted_at IS NULL AND status = 'active' AND mandate_expires_at > ? AND mandate_expires_at <= ?", t, soon),
        suspended: one("SELECT COUNT(*) AS n FROM automation_rules WHERE deleted_at IS NULL AND status = 'suspended'"),
      },
    };
  }

  /** Counts for a period, [from, to) by day, for regulatory reporting. No names or numbers. */
  report(from: string, to: string) {
    const a = `${from}T00:00:00.000Z`;
    const b = `${to}T00:00:00.000Z`;
    const groups = (sql: string) => Object.fromEntries((this.db.prepare(sql).all(a, b) as Array<{ k: string; n: number }>).map((r) => [r.k, r.n]));
    const count = (sql: string) => (this.db.prepare(sql).get(a, b) as { n: number }).n;
    const disputeList = DISPUTE_REASONS.map((r) => `'${r}'`).join(", ");
    return {
      from,
      to,
      payments: groups("SELECT status AS k, COUNT(*) AS n FROM transactions WHERE created_at >= ? AND created_at < ? GROUP BY status"),
      complaints: {
        opened: count("SELECT COUNT(*) AS n FROM support_tickets WHERE created_at >= ? AND created_at < ?"),
        disputesOpened: count(`SELECT COUNT(*) AS n FROM support_tickets WHERE created_at >= ? AND created_at < ? AND reason IN (${disputeList})`),
        resolved: groups("SELECT resolution AS k, COUNT(*) AS n FROM support_tickets WHERE resolved_at >= ? AND resolved_at < ? GROUP BY resolution"),
      },
      fraud: {
        reports: groups("SELECT reason AS k, COUNT(*) AS n FROM fraud_reports WHERE created_at >= ? AND created_at < ? GROUP BY reason"),
        automaticPauses: count("SELECT COUNT(*) AS n FROM sending_pauses WHERE kind = 'automatic' AND started_at >= ? AND started_at < ?"),
        reviewsDecided: groups("SELECT outcome AS k, COUNT(*) AS n FROM review_flags WHERE reviewed_at >= ? AND reviewed_at < ? GROUP BY outcome"),
      },
      staff: {
        refusedActions: count("SELECT COUNT(*) AS n FROM admin_audit WHERE outcome = 'denied' AND at >= ? AND at < ?"),
        failedSignIns: count("SELECT COUNT(*) AS n FROM admin_audit WHERE action LIKE 'sign_in.%' AND outcome = 'failed' AND at >= ? AND at < ?"),
        accessChanges: count("SELECT COUNT(*) AS n FROM staff_changes WHERE at >= ? AND at < ?"),
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Staff changes (super admin)

export class StaffAdmin {
  constructor(private readonly db: Database) {}

  private log(staffId: string, change: "added" | "role" | "disabled" | "enabled", detail: Record<string, unknown>, reason: string, by: string, at: Date) {
    this.db.prepare("INSERT INTO staff_changes (staff_id, change, detail, reason, by_staff, at) VALUES (?, ?, ?, ?, ?, ?)").run(staffId, change, JSON.stringify(detail), reason, by, at.toISOString());
  }

  private tx<T>(run: () => T): T {
    return inTransaction(this.db, run);
  }

  private row(id: string) {
    return this.db.prepare("SELECT id, role, disabled_at FROM staff WHERE id = ?").get(id) as { id: string; role: StaffRole; disabled_at: string | null } | undefined;
  }

  private activeSuperAdmins(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM staff WHERE role = 'super_admin' AND disabled_at IS NULL").get() as { n: number }).n;
  }

  private endSessions(staffId: string, at: Date) {
    this.db.prepare("UPDATE staff_sessions SET revoked_at = ? WHERE staff_id = ? AND revoked_at IS NULL").run(at.toISOString(), staffId);
  }

  add(input: { email: string; name: string; role: StaffRole }, reason: string, by: string, at: Date): { ok: true; id: string } | { ok: false; error: "email_taken" } {
    const email = input.email.toLowerCase();
    if (this.db.prepare("SELECT 1 FROM staff WHERE email = ?").get(email)) return { ok: false, error: "email_taken" };
    const id = `ST-${randomUUID()}`;
    this.tx(() => {
      this.db.prepare("INSERT INTO staff (id, email, name, role, created_at) VALUES (?, ?, ?, ?, ?)").run(id, email, input.name, input.role, at.toISOString());
      this.log(id, "added", { role: input.role }, reason, by, at);
    });
    return { ok: true, id };
  }

  /** A new role takes effect at once; the person signs in again. */
  setRole(id: string, role: StaffRole, reason: string, by: string, at: Date): "ok" | "not_found" | "yourself" | "unchanged" | "disabled" | "last_super_admin" {
    const row = this.row(id);
    if (!row) return "not_found";
    if (id === by) return "yourself";
    if (row.disabled_at) return "disabled";
    if (row.role === role) return "unchanged";
    if (row.role === "super_admin" && this.activeSuperAdmins() <= 1) return "last_super_admin";
    this.tx(() => {
      this.db.prepare("UPDATE staff SET role = ? WHERE id = ?").run(role, id);
      this.log(id, "role", { from: row.role, to: role }, reason, by, at);
      this.endSessions(id, at);
    });
    return "ok";
  }

  /** Ends their sessions at once. Staff records are kept (never deleted). */
  disable(id: string, reason: string, by: string, at: Date): "ok" | "not_found" | "yourself" | "unchanged" | "last_super_admin" {
    const row = this.row(id);
    if (!row) return "not_found";
    if (id === by) return "yourself";
    if (row.disabled_at) return "unchanged";
    if (row.role === "super_admin" && this.activeSuperAdmins() <= 1) return "last_super_admin";
    this.tx(() => {
      this.db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(at.toISOString(), id);
      this.log(id, "disabled", {}, reason, by, at);
      this.endSessions(id, at);
    });
    return "ok";
  }

  enable(id: string, reason: string, by: string, at: Date): "ok" | "not_found" | "unchanged" {
    const row = this.row(id);
    if (!row) return "not_found";
    if (!row.disabled_at) return "unchanged";
    this.tx(() => {
      this.db.prepare("UPDATE staff SET disabled_at = NULL WHERE id = ?").run(id);
      this.log(id, "enabled", {}, reason, by, at);
    });
    return "ok";
  }

  history(limit = 100) {
    return (
      this.db
        .prepare(
          `SELECT c.id, c.change, c.detail, c.reason, c.at, s.name AS who, b.name AS by_name FROM staff_changes c
           JOIN staff s ON s.id = c.staff_id JOIN staff b ON b.id = c.by_staff ORDER BY c.id DESC LIMIT ?`,
        )
        .all(limit) as Array<{ id: number; change: string; detail: string; reason: string; at: string; who: string; by_name: string }>
    ).map((r) => ({ id: r.id, change: r.change, detail: JSON.parse(r.detail) as Record<string, unknown>, reason: r.reason, staff: r.who, by: r.by_name, at: r.at }));
  }
}
