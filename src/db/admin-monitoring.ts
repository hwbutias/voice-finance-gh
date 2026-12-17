/**
 * ADMIN-001 part 2: read-only monitoring for staff. Payments, reconciliation,
 * customers, agents and automation, always masked: no full phone or account
 * numbers, no provider references beyond their last four characters, and no
 * way to change anything.
 */
import { parseBankRecipient } from "../banks.js";
import { parseBillRecipient } from "../billers.js";
import { parseCashRecipient } from "../cash.js";
import { TRANSACTION_STATUSES } from "../lifecycle.js";
import { normalizeGhanaPhone } from "../phone.js";
import { AdminQueries, maskRecipient, type MaskedCustomer } from "./admin.js";
import type { Database } from "./database.js";

/** A payment still not final after this long needs a look (my choice, not from the PRD). */
export const STUCK_MINUTES = 15;
const IN_FLIGHT = ["authorised", "submitted", "processing", "pending", "unknown"];
const ATTENTION = ["disputed", "reversed"];

export const TRANSACTION_STATUSES_FOR_ADMIN = TRANSACTION_STATUSES;
export type PaymentKind = "transfer" | "bank" | "bill" | "cash" | "automatic";

const maskReference = (ref: string | null) => (ref ? `••• ${ref.slice(-4)}` : null);

type TxRow = {
  id: string;
  user_id: string;
  status: string;
  amount_minor: number;
  fee_minor: number | null;
  recipient_id: string;
  provider_reference: string | null;
  created_at: string;
  updated_at: string;
  provider_id: string;
  automatic: number;
};

export type PaymentRow = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  kind: PaymentKind;
  amount: number;
  fee: number | null;
  provider: string;
  recipient: string;
  providerReference: string | null;
  customer: MaskedCustomer;
  /** Not final after STUCK_MINUTES, or disputed or reversed. */
  needsAttention: boolean;
};

const kindOf = (recipientId: string, automatic: boolean): PaymentKind =>
  automatic ? "automatic" : parseBillRecipient(recipientId) ? "bill" : parseCashRecipient(recipientId) ? "cash" : parseBankRecipient(recipientId) ? "bank" : "transfer";

export type PaymentFilter = { status?: string; kind?: PaymentKind; attention?: boolean; userId?: string };

export class MonitoringQueries {
  private readonly admin: AdminQueries;
  constructor(private readonly db: Database) {
    this.admin = new AdminQueries(db);
  }

  private txSelect(where: string) {
    return `SELECT t.id, t.user_id, t.status, t.amount_minor, t.fee_minor, t.recipient_id, t.provider_reference, t.created_at, t.updated_at,
              a.provider_id, EXISTS (SELECT 1 FROM automation_transfers x WHERE x.transaction_id = t.id) AS automatic
            FROM transactions t JOIN financial_accounts a ON a.id = t.source_account_id ${where}`;
  }

  private row(r: TxRow, now: Date): PaymentRow {
    const age = (now.getTime() - Date.parse(r.updated_at)) / 60_000;
    return {
      id: r.id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      status: r.status,
      kind: kindOf(r.recipient_id, r.automatic === 1),
      amount: r.amount_minor,
      fee: r.fee_minor,
      provider: r.provider_id,
      // Automatic transfers only move money between the customer's own accounts.
      recipient: r.automatic === 1 ? "own account" : maskRecipient(r.recipient_id),
      providerReference: maskReference(r.provider_reference),
      customer: this.admin.customer(r.user_id),
      needsAttention: (IN_FLIGHT.includes(r.status) && age >= STUCK_MINUTES) || ATTENTION.includes(r.status),
    };
  }

  /** Newest first. Drafts that never reached confirmation are left out. */
  payments(filter: PaymentFilter, now: Date, limit = 100): PaymentRow[] {
    const rows = this.db
      .prepare(this.txSelect("WHERE t.status NOT IN ('draft', 'validating') AND (? IS NULL OR t.status = ?) AND (? IS NULL OR t.user_id = ?) ORDER BY t.created_at DESC, t.rowid DESC LIMIT 1000"))
      .all(filter.status ?? null, filter.status ?? null, filter.userId ?? null, filter.userId ?? null) as TxRow[];
    return rows
      .map((r) => this.row(r, now))
      .filter((p) => (!filter.kind || p.kind === filter.kind) && (!filter.attention || p.needsAttention))
      .slice(0, limit);
  }

  payment(id: string, now: Date) {
    const r = this.db.prepare(this.txSelect("WHERE t.id = ?")).get(id) as TxRow | undefined;
    if (!r) return null;
    const events = this.db.prepare("SELECT from_status, to_status, event, at FROM transaction_events WHERE transaction_id = ? ORDER BY seq").all(id) as Array<{
      from_status: string; to_status: string; event: string; at: string;
    }>;
    const callbacks = this.db.prepare("SELECT status, channel, received_at FROM provider_callbacks WHERE transaction_id = ? ORDER BY received_at, id").all(id) as Array<{
      status: string; channel: string; received_at: string;
    }>;
    const risk = this.db.prepare("SELECT level, acknowledged_at FROM risk_assessments WHERE transaction_id = ? ORDER BY id DESC LIMIT 1").get(id) as
      | { level: string; acknowledged_at: string | null }
      | undefined;
    return {
      ...this.row(r, now),
      events: events.map((e) => ({ from: e.from_status, to: e.to_status, event: e.event, at: e.at })),
      providerUpdates: callbacks.map((c) => ({ status: c.status, channel: c.channel, at: c.received_at })),
      risk: risk ? { level: risk.level, acknowledged: risk.acknowledged_at !== null } : null,
    };
  }

  /**
   * Reconciliation for one day (UTC, which is Accra time): totals per provider,
   * and the payments where our record and the provider's last word disagree.
   */
  reconciliation(day: string, now: Date) {
    const totals = this.db
      .prepare(
        `SELECT a.provider_id AS provider, t.status, COUNT(*) AS n, SUM(t.amount_minor) AS amount, SUM(COALESCE(t.fee_minor, 0)) AS fees
         FROM transactions t JOIN financial_accounts a ON a.id = t.source_account_id
         WHERE substr(t.created_at, 1, 10) = ? AND t.status IN ('successful', 'failed', 'reversed', 'disputed', 'pending', 'unknown', 'processing', 'submitted')
         GROUP BY a.provider_id, t.status ORDER BY a.provider_id`,
      )
      .all(day) as Array<{ provider: string; status: string; n: number; amount: number; fees: number }>;
    const providers = new Map<string, { provider: string; successful: { count: number; amount: number; fees: number }; failed: number; open: number; other: number }>();
    for (const t of totals) {
      const p = providers.get(t.provider) ?? { provider: t.provider, successful: { count: 0, amount: 0, fees: 0 }, failed: 0, open: 0, other: 0 };
      if (t.status === "successful") p.successful = { count: t.n, amount: t.amount, fees: t.fees };
      else if (t.status === "failed") p.failed += t.n;
      else if (["pending", "unknown", "processing", "submitted"].includes(t.status)) p.open += t.n;
      else p.other += t.n;
      providers.set(t.provider, p);
    }

    // The provider's last update for each payment that day, compared with ours.
    const last = this.db
      .prepare(
        `SELECT t.id, t.status AS ours, t.provider_reference, c.status AS theirs
         FROM transactions t
         LEFT JOIN provider_callbacks c ON c.id = (SELECT id FROM provider_callbacks WHERE transaction_id = t.id ORDER BY received_at DESC, id DESC LIMIT 1)
         WHERE substr(t.created_at, 1, 10) = ? AND t.status NOT IN ('draft', 'validating', 'recipient_verified', 'awaiting_confirmation', 'awaiting_authentication', 'cancelled', 'expired')`,
      )
      .all(day) as Array<{ id: string; ours: string; provider_reference: string | null; theirs: string | null }>;
    const issues: Array<{ transactionId: string; ours: string; theirs: string | null; problem: "status_differs" | "no_provider_reference" | "not_final" }> = [];
    const stuck = new Set(this.payments({ attention: true }, now, 1000).filter((p) => p.createdAt.startsWith(day) && !ATTENTION.includes(p.status)).map((p) => p.id));
    for (const r of last) {
      if (r.theirs && ["successful", "failed"].includes(r.theirs) && r.theirs !== r.ours && !["reversed", "disputed"].includes(r.ours)) {
        issues.push({ transactionId: r.id, ours: r.ours, theirs: r.theirs, problem: "status_differs" });
      } else if (r.ours === "successful" && !r.provider_reference) {
        issues.push({ transactionId: r.id, ours: r.ours, theirs: r.theirs, problem: "no_provider_reference" });
      } else if (stuck.has(r.id)) {
        issues.push({ transactionId: r.id, ours: r.ours, theirs: r.theirs, problem: "not_final" });
      }
    }

    const agents = this.db
      .prepare(
        `SELECT r.agent_id, r.at, r.status FROM agent_reconciliations r
         WHERE r.id = (SELECT id FROM agent_reconciliations WHERE agent_id = r.agent_id ORDER BY at DESC, id DESC LIMIT 1)`,
      )
      .all() as Array<{ agent_id: string; at: string; status: string }>;
    return { day, providers: [...providers.values()], issues, agents: agents.map((a) => ({ agentId: a.agent_id, at: a.at, status: a.status })) };
  }

  /**
   * Find customers by phone number or customer ID: there is no list of everyone.
   * Results show the number masked.
   */
  findCustomers(query: string) {
    const q = query.trim();
    if (q.length < 3) return [];
    const phone = normalizeGhanaPhone(q);
    const rows = this.db
      .prepare("SELECT id FROM users WHERE id = ? OR (? IS NOT NULL AND phone_e164 = ?) LIMIT 20")
      .all(q, phone.ok ? phone.phone.e164 : null, phone.ok ? phone.phone.e164 : null) as Array<{ id: string }>;
    return rows.map((r) => this.customerSummary(r.id));
  }

  private customerSummary(userId: string) {
    const n = (sql: string, ...args: string[]) => (this.db.prepare(sql).get(...args) as { n: number }).n;
    const created = (this.db.prepare("SELECT created_at FROM users WHERE id = ?").get(userId) as { created_at: string } | undefined)?.created_at ?? null;
    return {
      ...this.admin.customer(userId),
      createdAt: created,
      accounts: n("SELECT COUNT(*) AS n FROM financial_accounts WHERE user_id = ? AND revoked_at IS NULL", userId),
      openFlags: n("SELECT COUNT(*) AS n FROM review_flags WHERE user_id = ? AND reviewed_at IS NULL", userId),
      isAgent: n("SELECT COUNT(*) AS n FROM agent_profiles WHERE user_id = ?", userId) > 0,
    };
  }

  customer(userId: string, now: Date) {
    if (!this.db.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) return null;
    const iso = now.toISOString();
    const accounts = this.db
      .prepare("SELECT id, provider_id, kind, display_name, identifier_masked, consent_expires_at, revoked_at FROM financial_accounts WHERE user_id = ? ORDER BY linked_at")
      .all(userId) as Array<{ id: string; provider_id: string; kind: string; display_name: string; identifier_masked: string; consent_expires_at: string | null; revoked_at: string | null }>;
    const devices = this.db.prepare("SELECT device_label, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC").all(userId, iso) as Array<{
      device_label: string; last_seen_at: string;
    }>;
    const rules = this.db.prepare("SELECT status, COUNT(*) AS n FROM automation_rules WHERE user_id = ? AND deleted_at IS NULL GROUP BY status").all(userId) as Array<{ status: string; n: number }>;
    const pause = this.db
      .prepare("SELECT kind, ends_at FROM sending_pauses WHERE user_id = ? AND lifted_at IS NULL AND started_at <= ? AND (ends_at IS NULL OR ends_at > ?) ORDER BY started_at DESC LIMIT 1")
      .get(userId, iso, iso) as { kind: string; ends_at: string | null } | undefined;
    return {
      ...this.customerSummary(userId),
      linkedAccounts: accounts.map((a) => ({
        provider: a.provider_id,
        kind: a.kind,
        name: a.display_name,
        number: a.identifier_masked,
        status: a.revoked_at ? "disconnected" : a.consent_expires_at && a.consent_expires_at <= iso ? "expired" : "connected",
      })),
      devices: devices.map((d) => ({ label: d.device_label, lastSeenAt: d.last_seen_at })),
      rules: Object.fromEntries(rules.map((r) => [r.status, r.n])) as Record<string, number>,
      pause: pause ? { kind: pause.kind, endsAt: pause.ends_at } : null,
      recentPayments: this.payments({ userId }, now, 10),
    };
  }

  agents() {
    const rows = this.db
      .prepare("SELECT p.id, p.user_id, p.cash_minor FROM agent_profiles p ORDER BY p.created_at, p.rowid")
      .all() as Array<{ id: string; user_id: string; cash_minor: number }>;
    return rows.map((a) => {
      const networks = this.db.prepare("SELECT network, float_minor, alert_threshold_minor FROM agent_networks WHERE agent_id = ? ORDER BY network").all(a.id) as Array<{
        network: string; float_minor: number; alert_threshold_minor: number | null;
      }>;
      const last = this.db.prepare("SELECT at, status FROM agent_reconciliations WHERE agent_id = ? ORDER BY at DESC, id DESC LIMIT 1").get(a.id) as
        | { at: string; status: string }
        | undefined;
      const counts = this.db.prepare("SELECT status, COUNT(*) AS n FROM agent_transactions WHERE agent_id = ? GROUP BY status").all(a.id) as Array<{ status: string; n: number }>;
      return {
        id: a.id,
        customer: this.admin.customer(a.user_id),
        cash: a.cash_minor,
        floats: networks.map((n) => ({ network: n.network, float: n.float_minor, low: n.alert_threshold_minor !== null && n.float_minor < n.alert_threshold_minor })),
        lastReconciliation: last ? { at: last.at, status: last.status } : null,
        transactions: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Record<string, number>,
      };
    });
  }

  /** Rule execution and failures (PRD: automation monitoring). */
  automation(now: Date) {
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
    const byStatus = this.db.prepare("SELECT status, COUNT(*) AS n FROM automation_rules WHERE deleted_at IS NULL GROUP BY status").all() as Array<{ status: string; n: number }>;
    const executions = this.db.prepare("SELECT status, COUNT(*) AS n, SUM(amount_minor) AS amount FROM automation_executions WHERE at >= ? GROUP BY status").all(week) as Array<{
      status: string; n: number; amount: number;
    }>;
    const skipped = this.db.prepare("SELECT reason, COUNT(*) AS n FROM automation_executions WHERE status = 'skipped' AND at >= ? GROUP BY reason ORDER BY n DESC").all(week) as Array<{
      reason: string; n: number;
    }>;
    const failed = this.db
      .prepare(
        `SELECT x.execution_id, x.user_id, x.reason, x.created_at, t.status AS payment_status
         FROM automation_transfers x LEFT JOIN transactions t ON t.id = x.transaction_id
         WHERE x.created_at >= ? AND (x.reason IS NOT NULL OR t.status IN ('failed', 'unknown', 'pending'))
         ORDER BY x.created_at DESC LIMIT 50`,
      )
      .all(week) as Array<{ execution_id: string; user_id: string; reason: string | null; created_at: string; payment_status: string | null }>;
    const suspended = this.db
      .prepare("SELECT id, user_id, name, mandate_expires_at, updated_at FROM automation_rules WHERE deleted_at IS NULL AND status = 'suspended' ORDER BY updated_at DESC LIMIT 50")
      .all() as Array<{ id: string; user_id: string; name: string; mandate_expires_at: string | null; updated_at: string }>;
    return {
      rules: Object.fromEntries(byStatus.map((r) => [r.status, r.n])) as Record<string, number>,
      last7Days: {
        planned: executions.find((e) => e.status === "planned")?.n ?? 0,
        plannedAmount: executions.find((e) => e.status === "planned")?.amount ?? 0,
        skipped: executions.find((e) => e.status === "skipped")?.n ?? 0,
        skippedByReason: skipped.map((s) => ({ reason: s.reason, count: s.n })),
      },
      failedTransfers: failed.map((f) => ({ executionId: f.execution_id, customer: this.admin.customer(f.user_id), reason: f.reason, paymentStatus: f.payment_status, at: f.created_at })),
      suspendedRules: suspended.map((s) => ({ id: s.id, name: s.name, customer: this.admin.customer(s.user_id), mandateExpiresAt: s.mandate_expires_at, since: s.updated_at })),
    };
  }
}
