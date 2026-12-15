/**
 * Saving agent records: float per network, physical cash, commission rates,
 * low-float alerts, cash-in/cash-out transactions and reconciliations.
 *
 * Same pattern as automation: load the ledger, let the tested core
 * (src/agent.ts) decide, save what changed in one database transaction. The
 * database also refuses to change a confirmed or failed transaction, or to
 * delete one, so records can't be quietly altered after the fact.
 */

import {
  AGENT_NETWORKS,
  type AgentLedger,
  type AgentNetwork,
  type AgentResult,
  type AgentTransaction,
  type FloatAlert,
  type Reconciliation,
} from "../agent.js";
import { pesewas } from "../money.js";
import { inTransaction, type Database } from "./database.js";

type NetworkRow = {
  network: AgentNetwork;
  float_minor: number;
  commission_bps: number;
  commission_min_minor: number;
  commission_max_minor: number;
  alert_threshold_minor: number | null;
};

type TransactionRow = {
  id: string;
  kind: AgentTransaction["kind"];
  network: AgentNetwork;
  amount_minor: number;
  commission_minor: number;
  customer_phone_e164: string;
  status: AgentTransaction["status"];
  provider_reference: string | null;
  created_at: string;
  settled_at: string | null;
};

export class AgentRepository {
  constructor(private readonly db: Database) {}

  /** Register a user as an agent with an opening ledger (usually from createLedger). */
  createAgent(agentId: string, userId: string, ledger: AgentLedger, now: Date): void {
    inTransaction(this.db, () => {
      const at = now.toISOString();
      this.db.prepare("INSERT INTO agent_profiles (id, user_id, cash_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(agentId, userId, ledger.cash, at, at);
      const insert = this.db.prepare(
        `INSERT INTO agent_networks (agent_id, network, float_minor, commission_bps, commission_min_minor, commission_max_minor, alert_threshold_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const n of AGENT_NETWORKS) {
        const c = ledger.commissionSchedule[n];
        insert.run(agentId, n, ledger.floats[n], c.basisPoints, c.min, c.max, alertFor(ledger.alerts, n));
      }
      this.persist(agentId, { ...ledger, transactions: [] }, ledger, now);
    });
  }

  agentIdForUser(userId: string): string | null {
    const row = this.db.prepare("SELECT id FROM agent_profiles WHERE user_id = ?").get(userId) as { id: string } | undefined;
    return row?.id ?? null;
  }

  load(agentId: string): AgentLedger | null {
    const profile = this.db.prepare("SELECT cash_minor FROM agent_profiles WHERE id = ?").get(agentId) as { cash_minor: number } | undefined;
    if (!profile) return null;
    const networks = this.db.prepare("SELECT * FROM agent_networks WHERE agent_id = ?").all(agentId) as NetworkRow[];
    const byNetwork = new Map(networks.map((n) => [n.network, n]));
    const get = (n: AgentNetwork) => {
      const row = byNetwork.get(n);
      if (!row) throw new Error(`Agent ${agentId} has no ${n} record.`);
      return row;
    };
    const transactions = (this.db.prepare("SELECT * FROM agent_transactions WHERE agent_id = ? ORDER BY position").all(agentId) as TransactionRow[]).map(toTransaction);
    return {
      floats: { mtn: pesewas(get("mtn").float_minor), telecel: pesewas(get("telecel").float_minor), at: pesewas(get("at").float_minor) },
      cash: pesewas(profile.cash_minor),
      transactions,
      alerts: AGENT_NETWORKS.flatMap((n): FloatAlert[] => {
        const t = get(n).alert_threshold_minor;
        return t === null ? [] : [{ network: n, threshold: pesewas(t) }];
      }),
      commissionSchedule: Object.fromEntries(
        AGENT_NETWORKS.map((n) => {
          const row = get(n);
          return [n, { basisPoints: row.commission_bps, min: pesewas(row.commission_min_minor), max: pesewas(row.commission_max_minor) }];
        }),
      ) as AgentLedger["commissionSchedule"],
    };
  }

  /**
   * Change the ledger with one of the core functions, e.g.
   *   repo.update(agentId, (l) => settleAgentTransaction(l, id, "confirmed", ref, now), now)
   */
  update(agentId: string, change: (ledger: AgentLedger) => AgentResult<AgentLedger>, now: Date): AgentResult<AgentLedger> | null {
    return inTransaction(this.db, () => {
      const before = this.load(agentId);
      if (!before) return null;
      const result = change(before);
      if (!result.ok) return result;
      this.persist(agentId, before, result.value, now);
      return result;
    });
  }

  saveReconciliation(agentId: string, reconciliation: Reconciliation): void {
    this.db
      .prepare("INSERT INTO agent_reconciliations (agent_id, at, status, result_json) VALUES (?, ?, ?, ?)")
      .run(agentId, reconciliation.at, reconciliation.status, JSON.stringify(reconciliation));
  }

  reconciliations(agentId: string): Reconciliation[] {
    const rows = this.db.prepare("SELECT result_json FROM agent_reconciliations WHERE agent_id = ? ORDER BY at, id").all(agentId) as Array<{ result_json: string }>;
    return rows.map((r) => JSON.parse(r.result_json) as Reconciliation);
  }

  // ---- internals ------------------------------------------------------------------

  private persist(agentId: string, before: AgentLedger, after: AgentLedger, now: Date): void {
    const at = now.toISOString();
    this.db.prepare("UPDATE agent_profiles SET cash_minor = ?, updated_at = ? WHERE id = ?").run(after.cash, at, agentId);
    const network = this.db.prepare("UPDATE agent_networks SET float_minor = ?, alert_threshold_minor = ? WHERE agent_id = ? AND network = ?");
    for (const n of AGENT_NETWORKS) network.run(after.floats[n], alertFor(after.alerts, n), agentId, n);

    const old = new Map(before.transactions.map((t) => [t.id, t]));
    let position = (this.db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM agent_transactions WHERE agent_id = ?").get(agentId) as { p: number }).p;
    const insert = this.db.prepare(
      `INSERT INTO agent_transactions (id, agent_id, kind, network, amount_minor, commission_minor, customer_phone_e164, status, provider_reference, created_at, settled_at, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const update = this.db.prepare("UPDATE agent_transactions SET status = ?, commission_minor = ?, provider_reference = ?, settled_at = ? WHERE id = ? AND agent_id = ?");
    for (const t of after.transactions) {
      const prior = old.get(t.id);
      if (!prior) {
        insert.run(t.id, agentId, t.kind, t.network, t.amount, t.commission, t.customerPhoneE164, t.status, t.providerReference, t.createdAt, t.settledAt, position++);
      } else if (prior.status !== t.status || prior.commission !== t.commission || prior.providerReference !== t.providerReference) {
        update.run(t.status, t.commission, t.providerReference, t.settledAt, t.id, agentId);
      }
    }
  }
}

function alertFor(alerts: readonly FloatAlert[], network: AgentNetwork): number | null {
  return alerts.find((a) => a.network === network)?.threshold ?? null;
}

function toTransaction(r: TransactionRow): AgentTransaction {
  return {
    id: r.id,
    kind: r.kind,
    network: r.network,
    amount: pesewas(r.amount_minor),
    commission: pesewas(r.commission_minor),
    customerPhoneE164: r.customer_phone_e164,
    status: r.status,
    providerReference: r.provider_reference,
    createdAt: r.created_at,
    settledAt: r.settled_at,
  };
}
