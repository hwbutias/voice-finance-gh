/**
 * Agent mode with the records kept on the development API server.
 * Same shape as the in-browser AgentStore, so the screens don't change.
 *
 * The screens work from the agent's ledger, so this store rebuilds one from
 * the server's answers (dashboard + transactions). Two differences:
 *  - Customer numbers arrive masked: the server never sends full customer
 *    numbers to the browser, so they always show as "055 ••• 0487".
 *  - Network answers and float reports use the dev-only /dev routes (stand-ins
 *    for the networks).
 */

import { AGENT_NETWORKS, type AgentLedger, type AgentNetwork, type AgentTransaction, type AgentTransactionKind, type Reconciliation } from "../../../src/agent.js";
import { pesewas, type Pesewas } from "../../../src/money.js";
import { ApiClient, type ApiAnswer, type Fetch } from "../api/client";
import type { AgentBackend, AgentStoreState, FloatReport } from "./store";

type DashboardView = {
  cash_minor: number;
  floats_minor: Record<AgentNetwork, number>;
  alerts: Array<{ network: AgentNetwork; threshold_minor: number }>;
  commission_schedule: Record<AgentNetwork, { basis_points: number; min_minor: number; max_minor: number }>;
};
type TxView = {
  id: string;
  kind: AgentTransactionKind;
  network: AgentNetwork;
  amount_minor: number;
  commission_minor: number;
  customer_phone_masked: string | null;
  status: AgentTransaction["status"];
  provider_reference: string | null;
  created_at: string;
  settled_at: string | null;
};

const EMPTY_LEDGER: AgentLedger = {
  floats: { mtn: pesewas(0), telecel: pesewas(0), at: pesewas(0) },
  cash: pesewas(0),
  transactions: [],
  alerts: [],
  commissionSchedule: Object.fromEntries(AGENT_NETWORKS.map((n) => [n, { basisPoints: 0, min: pesewas(0), max: pesewas(0) }])) as AgentLedger["commissionSchedule"],
};

export class ApiAgentStore implements AgentBackend {
  readonly mode = "api" as const;
  private state: AgentStoreState = { ledger: EMPTY_LEDGER, reconciliation: null, floatReport: "matches", error: null };
  private readonly listeners = new Set<() => void>();
  private readonly client: ApiClient;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetchFn?: Fetch } = {}) {
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetchFn);
  }

  getState = (): AgentStoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Fetch the agent's records and latest reconciliation. False if the server can't be reached or refuses. */
  async load(): Promise<boolean> {
    return this.guard(async () => {
      const [ok, recs] = await Promise.all([
        this.refresh(),
        this.client.call<{ reconciliations: Reconciliation[] }>("GET", "/agent/reconciliations"),
        // The server's simulated networks keep their own report setting: match what the controls show.
        this.client.call("POST", `/dev/agent/float-report/${this.state.floatReport}`),
      ]);
      if (recs.ok) this.set({ reconciliation: recs.body.reconciliations[0] ?? null });
      return ok;
    });
  }

  async start(kind: AgentTransactionKind, network: AgentNetwork, customerPhone: string, amount: Pesewas): Promise<boolean> {
    return this.guard(async () => {
      // The Idempotency-Key lets the server spot a repeated request, so it can't record the same cash-in twice.
      const r = await this.client.call<TxView>(
        "POST",
        "/agent/transactions",
        { kind, network, customer_phone: customerPhone, amount_minor: amount },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      if (!r.ok) return this.fail(r);
      return this.refresh();
    });
  }

  async settle(id: string, outcome: "confirmed" | "failed"): Promise<void> {
    await this.guard(async () => {
      const r = await this.client.call("POST", `/dev/agent/transactions/${encodeURIComponent(id)}/${outcome}`);
      if (!r.ok) return this.fail(r);
      return this.refresh();
    });
  }

  async setFloatAlert(network: AgentNetwork, threshold: Pesewas): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call("POST", "/agent/float-alerts", { network, threshold_minor: threshold });
      if (!r.ok) return this.fail(r);
      return this.refresh();
    }, false);
  }

  async setFloatReport(floatReport: FloatReport): Promise<void> {
    await this.guard(async () => {
      const r = await this.client.call("POST", `/dev/agent/float-report/${floatReport}`);
      if (!r.ok) return this.fail(r);
      this.set({ floatReport, error: null });
      return true;
    });
  }

  async runReconciliation(countedCash: Pesewas): Promise<Reconciliation | null> {
    return this.guard(async () => {
      const r = await this.client.call<Reconciliation>("POST", "/agent/reconcile", { counted_cash_minor: countedCash });
      if (!r.ok) return this.fail(r, null);
      this.set({ reconciliation: r.body, error: null });
      return r.body;
    }, null);
  }

  clearError(): void {
    this.set({ error: null });
  }

  // ---- helpers ------------------------------------------------------------------

  /** Rebuild the ledger from the dashboard and the transaction list. */
  private async refresh(): Promise<boolean> {
    const [dashboard, list] = await Promise.all([
      this.client.call<DashboardView>("GET", "/agent/dashboard"),
      this.client.call<{ transactions: TxView[] }>("GET", "/agent/transactions"),
    ]);
    if (!dashboard.ok) return this.fail(dashboard);
    if (!list.ok) return this.fail(list);
    const d = dashboard.body;
    const ledger: AgentLedger = {
      floats: Object.fromEntries(AGENT_NETWORKS.map((n) => [n, pesewas(d.floats_minor[n])])) as AgentLedger["floats"],
      cash: pesewas(d.cash_minor),
      // The server lists newest first; the ledger keeps them in order.
      transactions: list.body.transactions
        .slice()
        .reverse()
        .map((t) => ({
          id: t.id,
          kind: t.kind,
          network: t.network,
          amount: pesewas(t.amount_minor),
          commission: pesewas(t.commission_minor),
          customerPhoneE164: t.customer_phone_masked ?? "",
          status: t.status,
          providerReference: t.provider_reference,
          createdAt: t.created_at,
          settledAt: t.settled_at,
        })),
      alerts: d.alerts.map((a) => ({ network: a.network, threshold: pesewas(a.threshold_minor) })),
      commissionSchedule: Object.fromEntries(
        AGENT_NETWORKS.map((n) => [n, { basisPoints: d.commission_schedule[n].basis_points, min: pesewas(d.commission_schedule[n].min_minor), max: pesewas(d.commission_schedule[n].max_minor) }]),
      ) as AgentLedger["commissionSchedule"],
    };
    this.set({ ledger, error: null });
    return true;
  }

  /** Network failures become a plain message instead of an exception in the UI. */
  private async guard<T>(run: () => Promise<T>, onError?: T): Promise<T> {
    try {
      return await run();
    } catch {
      this.set({ error: "The dev API server can't be reached. Start it with npm run dev:full." });
      return (onError ?? false) as T;
    }
  }

  private fail(r: Extract<ApiAnswer<unknown>, { ok: false }>): false;
  private fail<T>(r: Extract<ApiAnswer<unknown>, { ok: false }>, value: T): T;
  private fail(r: Extract<ApiAnswer<unknown>, { ok: false }>, value: unknown = false): unknown {
    this.set({ error: r.message });
    return value;
  }

  private set(patch: Partial<AgentStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
