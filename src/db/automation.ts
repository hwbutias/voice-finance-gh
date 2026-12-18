/**
 * Saving automation rules and their executions.
 *
 * The engine (src/automation.ts) is pure: state in, state out. This layer loads
 * a user's state, lets the engine decide, and saves only what changed, all in
 * one database transaction. So the engine's safeguards (user-only activation,
 * mandates, no loops, one run per event) hold for stored data too, and the
 * database adds its own: an event ID is recorded once per user, executions
 * can't be edited, and an active rule must carry a mandate.
 *
 * Deleted rules are kept with a deleted_at time and hidden, so their
 * executions still make sense later.
 */

import {
  processIncoming,
  type AutomationResult,
  type AutomationRule,
  type AutomationState,
  type Execution,
  type FeeQuote,
  type IncomingEvent,
  type ProcessResult,
} from "../automation.js";
import { pesewas } from "../money.js";
import { inTransaction, type Database } from "./database.js";

export type AutomationRepoError = "account_not_owned";

/** What happened to a planned automatic transfer. */
export type SweepTransfer = {
  executionId: string;
  /** The payment that carries it; null when it was never sent (reason says why). */
  transactionId: string | null;
  reason: string | null;
};
export type AutomationRepoResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AutomationRepoError | Extract<AutomationResult<T>, { ok: false }>["error"]; message: string };

type RuleRow = {
  id: string;
  name: string;
  source_account_id: string;
  destination_account_id: string;
  max_balance_minor: number;
  min_transfer_minor: number;
  max_per_transfer_minor: number | null;
  daily_limit_minor: number | null;
  fee_handling: AutomationRule["feeHandling"];
  status: AutomationRule["status"];
  priority: number;
  mandate_id: string | null;
  mandate_expires_at: string | null;
  approval: "standing" | "each_time";
};

type ExecutionRow = {
  id: string;
  rule_id: string;
  event_id: string;
  at: string;
  status: Execution["status"];
  amount_minor: number;
  fee_minor: number;
  reason: Execution["reason"];
};

export class AutomationRepository {
  constructor(private readonly db: Database) {}

  load(userId: string): AutomationState {
    const rules = (
      this.db.prepare("SELECT * FROM automation_rules WHERE user_id = ? AND deleted_at IS NULL ORDER BY position").all(userId) as RuleRow[]
    ).map(toRule);
    const processedEventIds = (
      this.db.prepare("SELECT event_id FROM automation_processed_events WHERE user_id = ? ORDER BY processed_at, event_id").all(userId) as Array<{ event_id: string }>
    ).map((r) => r.event_id);
    const executions = (
      this.db.prepare("SELECT * FROM automation_executions WHERE user_id = ? ORDER BY at, id").all(userId) as ExecutionRow[]
    ).map(toExecution);
    return { rules, processedEventIds, executions };
  }

  /**
   * Change a user's rules with one of the engine's functions, e.g.
   *   repo.update(userId, (s) => activateRule(s, id, activation), now)
   * The engine's answer decides; nothing is saved if it refuses.
   */
  update(
    userId: string,
    change: (state: AutomationState) => AutomationResult<AutomationState>,
    now: Date,
  ): AutomationRepoResult<AutomationState> {
    return inTransaction(this.db, () => {
      const before = this.load(userId);
      const result = change(before);
      if (!result.ok) return result;
      const owned = this.checkOwnership(userId, result.value.rules);
      if (!owned.ok) return owned;
      this.persist(userId, before, result.value, now);
      return { ok: true, value: result.value };
    });
  }

  /**
   * Run the user's rules for money that arrived. Safe to call again with the
   * same event: it is recognised and nothing runs twice.
   */
  /**
   * Planned transfers that still need work: never started, or whose payment
   * was authorised but not yet submitted (e.g. the provider was down, or the
   * server stopped in between). Oldest first.
   */
  sweepsToRun(userId: string): Execution[] {
    const rows = this.db
      .prepare(
        `SELECT e.* FROM automation_executions e
           LEFT JOIN automation_transfers t ON t.execution_id = e.id
           LEFT JOIN transactions x ON x.id = t.transaction_id
         WHERE e.user_id = ? AND e.status = 'planned'
           AND (t.execution_id IS NULL OR (t.transaction_id IS NOT NULL AND x.status = 'authorised'))
         ORDER BY e.at, e.id`,
      )
      .all(userId) as ExecutionRow[];
    return rows.map(toExecution);
  }

  /** Link a planned transfer to its payment, or record why it was not sent. Recording twice keeps the first. */
  recordTransfer(userId: string, transfer: SweepTransfer, now: Date): void {
    this.db
      .prepare(
        `INSERT INTO automation_transfers (execution_id, user_id, transaction_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT (execution_id) DO NOTHING`,
      )
      .run(transfer.executionId, userId, transfer.transactionId, transfer.reason, now.toISOString());
  }

  /** Note why the provider refused a payment that was already created. */
  setTransferReason(executionId: string, reason: string): void {
    this.db.prepare("UPDATE automation_transfers SET reason = ? WHERE execution_id = ?").run(reason, executionId);
  }

  transfers(userId: string): Map<string, SweepTransfer> {
    const rows = this.db
      .prepare("SELECT execution_id, transaction_id, reason FROM automation_transfers WHERE user_id = ?")
      .all(userId) as Array<{ execution_id: string; transaction_id: string | null; reason: string | null }>;
    return new Map(rows.map((r) => [r.execution_id, { executionId: r.execution_id, transactionId: r.transaction_id, reason: r.reason }]));
  }

  processIncoming(userId: string, event: IncomingEvent, fee: FeeQuote, now: Date): ProcessResult {
    return inTransaction(this.db, () => {
      const before = this.load(userId);
      const result = processIncoming(before, event, fee);
      if (!result.duplicate) this.persist(userId, before, result.state, now);
      return result;
    });
  }

  // ---- internals ------------------------------------------------------------------

  private checkOwnership(userId: string, rules: readonly AutomationRule[]): AutomationRepoResult<null> {
    const owns = this.db.prepare("SELECT 1 FROM financial_accounts WHERE id = ? AND user_id = ?");
    for (const rule of rules) {
      for (const accountId of [rule.sourceAccountId, rule.destinationAccountId]) {
        if (owns.get(accountId, userId) === undefined) {
          return { ok: false, error: "account_not_owned", message: "A rule can only move money between your own linked accounts." };
        }
      }
    }
    return { ok: true, value: null };
  }

  private persist(userId: string, before: AutomationState, after: AutomationState, now: Date): void {
    const at = now.toISOString();

    // Rules: insert new ones, update changed ones, mark removed ones deleted.
    const previous = new Map(before.rules.map((r) => [r.id, r]));
    const nextPosition = (this.db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM automation_rules WHERE user_id = ?").get(userId) as { p: number }).p;
    let position = nextPosition;
    const insert = this.db.prepare(
      `INSERT INTO automation_rules (id, user_id, kind, name, source_account_id, destination_account_id, max_balance_minor, min_transfer_minor,
         max_per_transfer_minor, daily_limit_minor, fee_handling, status, priority, mandate_id, mandate_expires_at, approval, position, created_at, updated_at)
       VALUES (?, ?, 'balance_cap', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const update = this.db.prepare(
      `UPDATE automation_rules SET name = ?, source_account_id = ?, destination_account_id = ?, max_balance_minor = ?, min_transfer_minor = ?,
         max_per_transfer_minor = ?, daily_limit_minor = ?, fee_handling = ?, status = ?, priority = ?, mandate_id = ?, mandate_expires_at = ?, approval = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    );
    for (const rule of after.rules) {
      const old = previous.get(rule.id);
      const values = [
        rule.name,
        rule.sourceAccountId,
        rule.destinationAccountId,
        rule.maxBalance,
        rule.minTransfer,
        rule.maxPerTransfer,
        rule.dailyLimit,
        rule.feeHandling,
        rule.status,
        rule.priority,
        rule.mandateId,
        rule.mandateExpiresAt,
        rule.approval ?? "standing",
      ] as const;
      if (!old) insert.run(rule.id, userId, ...values, position++, at, at);
      else if (JSON.stringify(old) !== JSON.stringify(rule)) {
        const changed = update.run(...values, at, rule.id, userId);
        if (Number(changed.changes) !== 1) throw new Error(`Rule ${rule.id} could not be updated.`);
      }
    }
    const kept = new Set(after.rules.map((r) => r.id));
    const remove = this.db.prepare("UPDATE automation_rules SET deleted_at = ?, status = CASE WHEN status = 'active' THEN 'paused' ELSE status END, updated_at = ? WHERE id = ? AND user_id = ?");
    for (const rule of before.rules) if (!kept.has(rule.id)) remove.run(at, at, rule.id, userId);

    // Processed events and executions only ever grow.
    const seen = new Set(before.processedEventIds);
    const addEvent = this.db.prepare("INSERT INTO automation_processed_events (user_id, event_id, processed_at) VALUES (?, ?, ?)");
    for (const id of after.processedEventIds) if (!seen.has(id)) addEvent.run(userId, id, at);

    const known = new Set(before.executions.map((e) => e.id));
    const addExecution = this.db.prepare(
      "INSERT INTO automation_executions (id, user_id, rule_id, event_id, at, status, amount_minor, fee_minor, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const e of after.executions) {
      if (!known.has(e.id)) addExecution.run(e.id, userId, e.ruleId, e.eventId, e.at, e.status, e.amount, e.fee, e.reason);
    }
  }
}

function toRule(r: RuleRow): AutomationRule {
  return {
    id: r.id,
    name: r.name,
    kind: "balance_cap",
    sourceAccountId: r.source_account_id,
    destinationAccountId: r.destination_account_id,
    maxBalance: pesewas(r.max_balance_minor),
    minTransfer: pesewas(r.min_transfer_minor),
    maxPerTransfer: r.max_per_transfer_minor === null ? null : pesewas(r.max_per_transfer_minor),
    dailyLimit: r.daily_limit_minor === null ? null : pesewas(r.daily_limit_minor),
    feeHandling: r.fee_handling,
    status: r.status,
    priority: r.priority,
    mandateId: r.mandate_id,
    mandateExpiresAt: r.mandate_expires_at,
    ...(r.approval === "each_time" ? { approval: "each_time" as const } : {}),
  };
}

function toExecution(r: ExecutionRow): Execution {
  return {
    id: r.id,
    ruleId: r.rule_id,
    eventId: r.event_id,
    at: r.at,
    status: r.status,
    amount: pesewas(r.amount_minor),
    fee: pesewas(r.fee_minor),
    reason: r.reason,
  };
}
