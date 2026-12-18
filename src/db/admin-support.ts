/**
 * ADMIN-001 part 3a: support cases and disputes, language and AI analytics, and
 * provider and system health. Staff record what happened and what the provider
 * said. Nothing here moves or returns money: a reversal or refund happens at
 * the provider, and the payment's status follows from the provider's update.
 */
import type { Database } from "./database.js";
import { AdminQueries, type MaskedCustomer } from "./admin.js";
import { MonitoringQueries } from "./admin-monitoring.js";
import { MIGRATIONS } from "./schema.js";

export const CASE_STATUSES = ["open", "in_progress", "waiting_on_provider", "resolved"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const CASE_RESOLUTIONS = ["provider_confirmed_success", "provider_reversed", "agent_resolved", "customer_error", "no_fault_found", "referred_to_provider"] as const;
export type CaseResolution = (typeof CASE_RESOLUTIONS)[number];
/** Reasons that are about money: these are disputes. */
export const DISPUTE_REASONS = ["cash_not_given", "money_not_arrived", "charged_but_failed", "wrong_amount"] as const;

type CaseRow = {
  id: string;
  user_id: string;
  transaction_id: string;
  reason: string;
  note: string | null;
  status_at_report: string;
  created_at: string;
  status: CaseStatus;
  assigned_to: string | null;
  assigned_name: string | null;
  resolution: CaseResolution | null;
  resolved_at: string | null;
};

export type SupportCase = {
  id: string;
  reason: string;
  isDispute: boolean;
  /** The customer's own words (they were asked not to write a PIN or code). */
  note: string | null;
  statusAtReport: string;
  createdAt: string;
  status: CaseStatus;
  assignedTo: { id: string; name: string } | null;
  resolution: CaseResolution | null;
  resolvedAt: string | null;
  customer: MaskedCustomer;
  transactionId: string;
  /** The payment's status now. */
  paymentStatus: string | null;
  amount: number | null;
};

export type CaseNote = { id: number; kind: "note" | "status" | "assigned" | "resolved"; body: string; staffName: string; at: string };

export class SupportCases {
  private readonly admin: AdminQueries;
  private readonly monitoring: MonitoringQueries;
  constructor(private readonly db: Database) {
    this.admin = new AdminQueries(db);
    this.monitoring = new MonitoringQueries(db);
  }

  private view(r: CaseRow): SupportCase {
    const tx = this.db.prepare("SELECT status, amount_minor FROM transactions WHERE id = ?").get(r.transaction_id) as { status: string; amount_minor: number } | undefined;
    return {
      id: r.id,
      reason: r.reason,
      isDispute: (DISPUTE_REASONS as readonly string[]).includes(r.reason),
      note: r.note,
      statusAtReport: r.status_at_report,
      createdAt: r.created_at,
      status: r.status,
      assignedTo: r.assigned_to ? { id: r.assigned_to, name: r.assigned_name ?? "" } : null,
      resolution: r.resolution,
      resolvedAt: r.resolved_at,
      customer: this.admin.customer(r.user_id),
      transactionId: r.transaction_id,
      paymentStatus: tx?.status ?? null,
      amount: tx?.amount_minor ?? null,
    };
  }

  private select(where: string) {
    return `SELECT t.*, s.name AS assigned_name FROM support_tickets t LEFT JOIN staff s ON s.id = t.assigned_to ${where}`;
  }

  /** Unresolved first (oldest first); then resolved (newest first). */
  list(filter: { status?: CaseStatus | "unresolved"; disputesOnly?: boolean }, limit = 200): SupportCase[] {
    const rows = this.db
      .prepare(
        this.select(`WHERE (? IS NULL OR t.status = ? OR (? = 'unresolved' AND t.status <> 'resolved'))
          ORDER BY t.status = 'resolved', CASE WHEN t.status = 'resolved' THEN t.resolved_at END DESC, t.created_at, t.rowid LIMIT ?`),
      )
      .all(filter.status ?? null, filter.status ?? null, filter.status ?? null, limit) as CaseRow[];
    return rows.map((r) => this.view(r)).filter((c) => !filter.disputesOnly || c.isDispute);
  }

  row(id: string): CaseRow | null {
    return (this.db.prepare(this.select("WHERE t.id = ?")).get(id) as CaseRow | undefined) ?? null;
  }

  get(id: string, now: Date) {
    const r = this.row(id);
    if (!r) return null;
    const notes = this.db
      .prepare("SELECT n.id, n.kind, n.body, n.at, s.name FROM ticket_notes n JOIN staff s ON s.id = n.staff_id WHERE n.ticket_id = ? ORDER BY n.id")
      .all(id) as Array<{ id: number; kind: CaseNote["kind"]; body: string; at: string; name: string }>;
    return {
      ...this.view(r),
      notes: notes.map((n) => ({ id: n.id, kind: n.kind, body: n.body, staffName: n.name, at: n.at })),
      payment: this.monitoring.payment(r.transaction_id, now),
    };
  }

  private note(ticketId: string, staffId: string, kind: CaseNote["kind"], body: string, at: Date) {
    this.db.prepare("INSERT INTO ticket_notes (ticket_id, staff_id, kind, body, at) VALUES (?, ?, ?, ?, ?)").run(ticketId, staffId, kind, body, at.toISOString());
  }

  addNote(ticketId: string, staffId: string, body: string, at: Date) {
    this.note(ticketId, staffId, "note", body, at);
  }

  /** Move an unresolved case along. Returns false if it's resolved. */
  setStatus(ticketId: string, staffId: string, status: Exclude<CaseStatus, "resolved">, at: Date): boolean {
    const r = this.row(ticketId);
    if (!r || r.status === "resolved") return false;
    this.db.prepare("UPDATE support_tickets SET status = ? WHERE id = ?").run(status, ticketId);
    this.note(ticketId, staffId, "status", status, at);
    return true;
  }

  assign(ticketId: string, staffId: string, assignee: { id: string; name: string } | null, at: Date): boolean {
    const r = this.row(ticketId);
    if (!r || r.status === "resolved") return false;
    this.db.prepare("UPDATE support_tickets SET assigned_to = ? WHERE id = ?").run(assignee?.id ?? null, ticketId);
    this.note(ticketId, staffId, "assigned", assignee ? assignee.name : "nobody", at);
    return true;
  }

  /** Close a case with an outcome and a reason. A resolved case can't be reopened or changed. */
  resolve(ticketId: string, staffId: string, resolution: CaseResolution, reason: string, at: Date): boolean {
    const r = this.row(ticketId);
    if (!r || r.status === "resolved") return false;
    this.db.prepare("UPDATE support_tickets SET status = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?").run(resolution, at.toISOString(), ticketId);
    this.note(ticketId, staffId, "resolved", `${resolution}: ${reason}`, at);
    return true;
  }

  counts() {
    const rows = this.db.prepare("SELECT status, reason, COUNT(*) AS n FROM support_tickets GROUP BY status, reason").all() as Array<{ status: CaseStatus; reason: string; n: number }>;
    const unresolved = rows.filter((r) => r.status !== "resolved");
    return {
      unresolved: unresolved.reduce((a, r) => a + r.n, 0),
      unresolvedDisputes: unresolved.filter((r) => (DISPUTE_REASONS as readonly string[]).includes(r.reason)).reduce((a, r) => a + r.n, 0),
      waitingOnProvider: rows.filter((r) => r.status === "waiting_on_provider").reduce((a, r) => a + r.n, 0),
    };
  }
}

/** Language and AI monitoring: what the assistant understood, by language and kind of request. */
export function assistantAnalytics(db: Database, now: Date, days = 30) {
  const since = new Date(now.getTime() - days * 24 * 60 * 60_000).toISOString();
  const rows = db.prepare("SELECT language, interpreter, outcome, intents, substr(at, 1, 10) AS day FROM assistant_events WHERE at >= ?").all(since) as Array<{
    language: "en" | "tw"; interpreter: string; outcome: string; intents: string; day: string;
  }>;
  const tally = <K extends string>(keys: (r: (typeof rows)[number]) => K[]) => {
    const out = new Map<K, { total: number; understood: number }>();
    for (const r of rows)
      for (const k of keys(r)) {
        const t = out.get(k) ?? { total: 0, understood: 0 };
        t.total += 1;
        if (r.outcome === "understood") t.understood += 1;
        out.set(k, t);
      }
    return [...out.entries()].map(([key, t]) => ({ key, ...t, rate: t.total ? t.understood / t.total : 0 }));
  };
  const outcomes: Record<string, number> = {};
  for (const r of rows) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
  const intents = new Map<string, number>();
  for (const r of rows) for (const i of JSON.parse(r.intents) as string[]) intents.set(i, (intents.get(i) ?? 0) + 1);
  const corrections = (db.prepare("SELECT COUNT(*) AS n FROM insight_corrections WHERE updated_at >= ?").get(since) as { n: number }).n;
  return {
    days,
    total: rows.length,
    outcomes,
    byLanguage: tally((r) => [r.language]),
    byInterpreter: tally((r) => [r.interpreter]),
    byDay: tally((r) => [r.day]).sort((a, b) => a.key.localeCompare(b.key)),
    intents: [...intents.entries()].map(([intent, count]) => ({ intent, count })).sort((a, b) => b.count - a.count),
    /** Spending categories customers corrected: where the automatic categories were wrong. */
    categoryCorrections: corrections,
  };
}

/** Provider and system health from what the database already records. */
export function systemHealth(db: Database, now: Date) {
  const since = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
  const version = (db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null }).v ?? 0;
  const providers = db
    .prepare(
      `SELECT a.provider_id AS provider,
              SUM(t.status = 'successful') AS successful,
              SUM(t.status = 'failed') AS failed,
              SUM(t.status IN ('pending', 'unknown', 'processing', 'submitted')) AS open,
              COUNT(*) AS total,
              (SELECT MAX(c.received_at) FROM provider_callbacks c JOIN transactions t2 ON t2.id = c.transaction_id
                 JOIN financial_accounts a2 ON a2.id = t2.source_account_id WHERE a2.provider_id = a.provider_id) AS last_update
       FROM transactions t JOIN financial_accounts a ON a.id = t.source_account_id
       WHERE t.created_at >= ? AND t.status NOT IN ('draft', 'validating', 'recipient_verified', 'awaiting_confirmation', 'awaiting_authentication', 'cancelled', 'expired')
       GROUP BY a.provider_id ORDER BY a.provider_id`,
    )
    .all(since) as Array<{ provider: string; successful: number; failed: number; open: number; total: number; last_update: string | null }>;
  const linked = db.prepare("SELECT DISTINCT provider_id FROM financial_accounts ORDER BY provider_id").all() as Array<{ provider_id: string }>;
  const memory = process.memoryUsage();
  return {
    checkedAt: now.toISOString(),
    database: { ok: (db.prepare("SELECT 1 AS ok").get() as { ok: number }).ok === 1, schemaVersion: version, latestVersion: MIGRATIONS.length },
    server: { uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(memory.rss / 1024 / 1024), node: process.version },
    // Last encrypted backup (decision 8): from the audit trail the backup job writes.
    backup: {
      lastOkAt: (db.prepare("SELECT MAX(at) AS at FROM admin_audit WHERE action = 'database_backup' AND outcome = 'ok'").get() as { at: string | null }).at,
      lastFailedAt: (db.prepare("SELECT MAX(at) AS at FROM admin_audit WHERE action = 'database_backup' AND outcome = 'failed'").get() as { at: string | null }).at,
    },
    providers: linked.map(({ provider_id }) => {
      const p = providers.find((x) => x.provider === provider_id);
      const finished = p ? p.successful + p.failed : 0;
      return {
        provider: provider_id,
        last24h: { total: p?.total ?? 0, successful: p?.successful ?? 0, failed: p?.failed ?? 0, open: p?.open ?? 0 },
        successRate: finished ? (p!.successful / finished) : null,
        lastUpdate: p?.last_update ?? null,
        /** Simulated providers in development. */
        simulated: true,
        state: !p || finished === 0 ? "no_traffic" : p.successful / finished < 0.8 || p.open > 3 ? "degraded" : "ok",
      };
    }),
    openCases: new SupportCases(db).counts(),
  };
}
