/**
 * Prototype store for agent mode. Decisions come from the tested core
 * (src/agent.ts). Provider confirmations and float reports are simulated with
 * the prototype controls above the phone.
 *
 * The screens talk to an AgentBackend: this in-browser store, or
 * ApiAgentStore (api-store.ts), which keeps the agent's records on the dev server.
 */

import {
  AGENT_NETWORKS,
  createLedger,
  reconcile,
  setFloatAlert,
  settleAgentTransaction,
  startAgentTransaction,
  type AgentLedger,
  type AgentNetwork,
  type AgentTransactionKind,
  type Reconciliation,
} from "../../../src/agent.js";
import { cedis, pesewas, type Pesewas } from "../../../src/money.js";

/** DEMO commission rates. Real rates depend on network agreements, which are not settled. */
const DEMO_COMMISSION = { basisPoints: 50, min: pesewas(10), max: cedis(5) };

/** How the simulated providers report float when the agent reconciles. */
export type FloatReport = "matches" | "mtn_short" | "at_unreachable";

export type AgentStoreState = {
  ledger: AgentLedger;
  reconciliation: Reconciliation | null;
  floatReport: FloatReport;
  error: string | null;
};

/** Everything the agent screens need, whoever keeps the records. */
export interface AgentBackend {
  readonly mode: "local" | "api";
  getState: () => AgentStoreState;
  subscribe: (listener: () => void) => () => void;
  /** Record a cash-in / cash-out as pending. False (with an error) if refused. */
  start(kind: AgentTransactionKind, network: AgentNetwork, customerPhone: string, amount: Pesewas): Promise<boolean>;
  /** Demo: the network answers for a pending transaction. */
  settle(id: string, outcome: "confirmed" | "failed"): Promise<void>;
  /** Demo: how the networks report float at the next reconciliation. */
  setFloatReport(floatReport: FloatReport): Promise<void>;
  /** Null (with an error) if it couldn't run. */
  runReconciliation(countedCash: Pesewas): Promise<Reconciliation | null>;
  /** Warn when this network's float is at or below the threshold (AGENT-07). */
  setFloatAlert(network: AgentNetwork, threshold: Pesewas): Promise<boolean>;
  clearError(): void;
}

export class AgentStore implements AgentBackend {
  readonly mode = "local" as const;
  private state: AgentStoreState;
  private readonly listeners = new Set<() => void>();
  private counter = 0;

  constructor(private readonly now: () => Date = () => new Date()) {
    let ledger = createLedger({
      floats: { mtn: cedis(8_500), telecel: cedis(3_200), at: cedis(450) },
      cash: cedis(6_000),
      commissionSchedule: { mtn: DEMO_COMMISSION, telecel: DEMO_COMMISSION, at: DEMO_COMMISSION },
    });
    ledger = setFloatAlert(ledger, "telecel", cedis(500));
    ledger = setFloatAlert(ledger, "at", cedis(500));
    this.state = { ledger, reconciliation: null, floatReport: "matches", error: null };
    this.seed();
  }

  getState = (): AgentStoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<AgentStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** A morning's work, so the dashboard isn't empty. Built through the same core functions. */
  private seed(): void {
    const today = this.now();
    let step = 6;
    // Times through the morning; early in the day, the last few minutes instead (never in the future).
    const at = (h: number, m: number) => {
      const d = new Date(today);
      d.setUTCHours(h, m, 0, 0);
      return d <= today ? d : new Date(today.getTime() - step-- * 5 * 60_000);
    };
    const rows: Array<[AgentTransactionKind, AgentNetwork, number, string, Date, "confirmed" | "failed" | null]> = [
      ["cash_in", "mtn", 500, "0558800487", at(8, 5), "confirmed"],
      ["cash_out", "mtn", 1_200, "0241112233", at(8, 40), "confirmed"],
      ["cash_out", "telecel", 300, "0201234567", at(9, 15), "confirmed"],
      ["cash_in", "at", 150, "0265554433", at(9, 50), "failed"],
      ["cash_in", "mtn", 250, "0244556677", at(10, 20), "confirmed"],
      ["cash_out", "telecel", 400, "0209988776", at(10, 45), null],
    ];
    let ledger = this.state.ledger;
    for (const [kind, network, amount, phone, when, outcome] of rows) {
      const id = this.nextId();
      const started = startAgentTransaction(ledger, { id, kind, network, amount: cedis(amount), customerPhone: phone, now: when });
      if (!started.ok) continue;
      ledger = started.value;
      if (outcome) {
        const settled = settleAgentTransaction(ledger, id, outcome, `DEMO-${network.toUpperCase()}-AGT-${this.counter}`, when);
        if (settled.ok) ledger = settled.value;
      }
    }
    this.state = { ...this.state, ledger };
  }

  private nextId(): string {
    return `DEMO-AGT-${String(++this.counter).padStart(4, "0")}`;
  }

  /** Record a cash-in / cash-out as pending. Returns false (with an error) if refused. */
  async start(kind: AgentTransactionKind, network: AgentNetwork, customerPhone: string, amount: Pesewas): Promise<boolean> {
    const result = startAgentTransaction(this.state.ledger, { id: this.nextId(), kind, network, amount, customerPhone, now: this.now() });
    if (!result.ok) {
      this.counter--; // the ID was not used
      this.set({ error: result.message });
      return false;
    }
    this.set({ ledger: result.value, error: null });
    return true;
  }

  async settle(id: string, outcome: "confirmed" | "failed"): Promise<void> {
    const result = settleAgentTransaction(this.state.ledger, id, outcome, `DEMO-PROVIDER-REF-${id.slice(-4)}`, this.now());
    if (!result.ok) return this.set({ error: result.message });
    this.set({ ledger: result.value, error: null });
  }

  async setFloatReport(floatReport: FloatReport): Promise<void> {
    this.set({ floatReport });
  }

  async setFloatAlert(network: AgentNetwork, threshold: Pesewas): Promise<boolean> {
    this.set({ ledger: setFloatAlert(this.state.ledger, network, threshold), error: null });
    return true;
  }

  async runReconciliation(countedCash: Pesewas): Promise<Reconciliation> {
    const { ledger, floatReport } = this.state;
    const reported = Object.fromEntries(AGENT_NETWORKS.map((n) => [n, ledger.floats[n]])) as Record<AgentNetwork, Pesewas | null>;
    if (floatReport === "mtn_short") reported.mtn = pesewas(ledger.floats.mtn - cedis(50));
    if (floatReport === "at_unreachable") reported.at = null;
    const reconciliation = reconcile(ledger, { reportedFloats: reported, countedCash, now: this.now() });
    this.set({ reconciliation });
    return reconciliation;
  }

  clearError(): void {
    this.set({ error: null });
  }
}
