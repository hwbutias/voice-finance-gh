/**
 * Agent operations (PRD §19, AGENT-001..07, CASH-001).
 *
 * A Mobile Money agent keeps electronic float on each network and physical cash
 * in the shop. This module records cash-in / cash-out, commissions, low-float
 * alerts and reconciliation. It is pure: every function returns a new ledger.
 *
 * Rules:
 *  - A transaction changes float and cash only when the provider confirms it.
 *    "Agent releases physical cash only after provider confirmation."
 *  - While pending, the money is reserved, so the agent can't promise the same
 *    float or cash twice.
 *  - Confirming or failing the same transaction again changes nothing; a
 *    different answer after a final one is an error, never a silent overwrite.
 *  - Physical cash is shared across networks; electronic float is per network.
 *  - Commissions are recorded earnings. They are kept apart from float, because
 *    how and when networks pay them is not confirmed (PRD §34).
 */

import { add, pesewas, subtract, ZERO, type Pesewas } from "./money.js";
import { normalizeGhanaPhone } from "./phone.js";
import { calculateFee, type FeeSchedule } from "./provider/mock.js";

export const AGENT_NETWORKS = ["mtn", "telecel", "at"] as const;
export type AgentNetwork = (typeof AGENT_NETWORKS)[number];
export type NetworkFilter = AgentNetwork | "all";

/** cash_in: customer hands over cash, agent sends e-money. cash_out: the reverse. */
export type AgentTransactionKind = "cash_in" | "cash_out";
export type AgentTransactionStatus = "pending" | "confirmed" | "failed";

export type AgentTransaction = {
  id: string;
  kind: AgentTransactionKind;
  network: AgentNetwork;
  amount: Pesewas;
  /** Recorded when confirmed; until then, the expected commission. */
  commission: Pesewas;
  customerPhoneE164: string;
  status: AgentTransactionStatus;
  providerReference: string | null;
  createdAt: string;
  settledAt: string | null;
};

export type FloatAlert = { network: AgentNetwork; threshold: Pesewas };

export type AgentLedger = {
  /** Float per network according to our records (confirmed transactions only). */
  floats: Record<AgentNetwork, Pesewas>;
  cash: Pesewas;
  transactions: AgentTransaction[];
  alerts: FloatAlert[];
  commissionSchedule: Record<AgentNetwork, FeeSchedule>;
};

export type AgentError =
  | "invalid_amount"
  | "invalid_phone"
  | "insufficient_float"
  | "insufficient_cash"
  | "duplicate_transaction"
  | "not_found"
  | "reference_required"
  | "conflicting_status";

export type AgentResult<T> = { ok: true; value: T } | { ok: false; error: AgentError; message: string };

const fail = <T>(error: AgentError, message: string): AgentResult<T> => ({ ok: false, error, message });

export const NETWORK_NAMES: Record<AgentNetwork, string> = { mtn: "MTN", telecel: "Telecel", at: "AT Money" };

export function createLedger(input: {
  floats: Record<AgentNetwork, Pesewas>;
  cash: Pesewas;
  commissionSchedule: Record<AgentNetwork, FeeSchedule>;
  alerts?: FloatAlert[];
}): AgentLedger {
  return { floats: { ...input.floats }, cash: input.cash, transactions: [], alerts: input.alerts ?? [], commissionSchedule: input.commissionSchedule };
}

const pendingOf = (ledger: AgentLedger, kind: AgentTransactionKind, network?: AgentNetwork) =>
  ledger.transactions
    .filter((t) => t.status === "pending" && t.kind === kind && (network === undefined || t.network === network))
    .reduce((sum, t) => add(sum, t.amount), ZERO);

/** Float the agent can still promise: recorded float minus pending cash-ins on that network. */
export function availableFloat(ledger: AgentLedger, network: AgentNetwork): Pesewas {
  return subtract(ledger.floats[network], pendingOf(ledger, "cash_in", network));
}

/** Cash the agent can still promise: cash on hand minus pending cash-outs. */
export function availableCash(ledger: AgentLedger): Pesewas {
  return subtract(ledger.cash, pendingOf(ledger, "cash_out"));
}

export function expectedCommission(ledger: AgentLedger, network: AgentNetwork, amount: Pesewas): Pesewas {
  return calculateFee(amount, ledger.commissionSchedule[network]);
}

/**
 * Record a cash-in or cash-out as pending, after the customer's number and the
 * amount are checked and the money is reserved. Nothing moves yet.
 */
export function startAgentTransaction(
  ledger: AgentLedger,
  input: { id: string; kind: AgentTransactionKind; network: AgentNetwork; amount: Pesewas; customerPhone: string; now: Date },
): AgentResult<AgentLedger> {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return fail("invalid_amount", "Enter an amount above zero.");
  if (ledger.transactions.some((t) => t.id === input.id)) return fail("duplicate_transaction", "This transaction was already recorded.");
  const phone = normalizeGhanaPhone(input.customerPhone);
  if (!phone.ok) return fail("invalid_phone", "That doesn't look like a Ghana mobile number.");

  if (input.kind === "cash_in" && input.amount > availableFloat(ledger, input.network)) {
    return fail("insufficient_float", `Not enough ${NETWORK_NAMES[input.network]} float for this deposit.`);
  }
  if (input.kind === "cash_out" && input.amount > availableCash(ledger)) {
    return fail("insufficient_cash", "Not enough physical cash on hand for this withdrawal.");
  }

  const transaction: AgentTransaction = {
    id: input.id,
    kind: input.kind,
    network: input.network,
    amount: input.amount,
    commission: expectedCommission(ledger, input.network, input.amount),
    customerPhoneE164: phone.phone.e164,
    status: "pending",
    providerReference: null,
    createdAt: input.now.toISOString(),
    settledAt: null,
  };
  return { ok: true, value: { ...ledger, transactions: [...ledger.transactions, transaction] } };
}

/**
 * Apply the provider's answer. "confirmed" moves float and cash; "failed"
 * releases the reservation. Repeating the same answer is a no-op.
 */
export function settleAgentTransaction(
  ledger: AgentLedger,
  id: string,
  outcome: "confirmed" | "failed",
  providerReference: string,
  now: Date,
): AgentResult<AgentLedger> {
  const tx = ledger.transactions.find((t) => t.id === id);
  if (!tx) return fail("not_found", "Transaction not found.");
  if (providerReference.trim() === "") return fail("reference_required", "A provider reference is required.");
  if (tx.status === outcome) return { ok: true, value: ledger };
  if (tx.status !== "pending") {
    return fail("conflicting_status", `This transaction is already ${tx.status}; the provider now says ${outcome}. Check with the provider.`);
  }

  const settled: AgentTransaction = {
    ...tx,
    status: outcome,
    providerReference,
    settledAt: now.toISOString(),
    commission: outcome === "confirmed" ? tx.commission : ZERO,
  };
  const transactions = ledger.transactions.map((t) => (t.id === id ? settled : t));
  if (outcome === "failed") return { ok: true, value: { ...ledger, transactions } };

  const floats = { ...ledger.floats };
  let cash = ledger.cash;
  if (tx.kind === "cash_in") {
    floats[tx.network] = subtract(floats[tx.network], tx.amount);
    cash = add(cash, tx.amount);
  } else {
    floats[tx.network] = add(floats[tx.network], tx.amount);
    cash = subtract(cash, tx.amount);
  }
  return { ok: true, value: { ...ledger, floats, cash, transactions } };
}

export function setFloatAlert(ledger: AgentLedger, network: AgentNetwork, threshold: Pesewas): AgentLedger {
  return { ...ledger, alerts: [...ledger.alerts.filter((a) => a.network !== network), { network, threshold }] };
}

/** Networks whose available float is at or below their alert threshold. */
export function lowFloatAlerts(ledger: AgentLedger): Array<FloatAlert & { available: Pesewas }> {
  return ledger.alerts
    .map((alert) => ({ ...alert, available: availableFloat(ledger, alert.network) }))
    .filter((alert) => alert.available <= alert.threshold);
}

export type AgentSummary = {
  filter: NetworkFilter;
  float: Pesewas;
  /** Physical cash is shared by all networks, so it is the same for every filter. */
  cash: Pesewas;
  deposits: Pesewas;
  withdrawals: Pesewas;
  commissions: Pesewas;
  count: number;
  pending: number;
};

/** Totals for one network or all, for one day (UTC date; Ghana is UTC+0 all year). */
export function summarize(ledger: AgentLedger, filter: NetworkFilter, day: Date): AgentSummary {
  const dayKey = day.toISOString().slice(0, 10);
  const inFilter = (t: AgentTransaction) => filter === "all" || t.network === filter;
  const today = ledger.transactions.filter((t) => inFilter(t) && t.createdAt.slice(0, 10) === dayKey);
  const confirmed = today.filter((t) => t.status === "confirmed");
  const total = (kind: AgentTransactionKind) => confirmed.filter((t) => t.kind === kind).reduce((s, t) => add(s, t.amount), ZERO);
  const networks: readonly AgentNetwork[] = filter === "all" ? AGENT_NETWORKS : [filter];
  return {
    filter,
    float: networks.reduce((s, n) => add(s, ledger.floats[n]), ZERO),
    cash: ledger.cash,
    deposits: total("cash_in"),
    withdrawals: total("cash_out"),
    commissions: confirmed.reduce((s, t) => add(s, t.commission), ZERO),
    count: confirmed.length,
    pending: ledger.transactions.filter((t) => inFilter(t) && t.status === "pending").length,
  };
}

export type NetworkReconciliation = {
  network: AgentNetwork;
  expected: Pesewas;
  /** null: the provider could not be reached. */
  reported: Pesewas | null;
  /** reported − expected. Positive: more than our records say. */
  variance: Pesewas | null;
};

export type ReconciliationStatus =
  /** Everything matches and nothing is pending. */
  | "balanced"
  /** At least one difference was found. */
  | "variance"
  /** No difference found, but some networks couldn't be checked or transactions are pending. */
  | "incomplete";

export type Reconciliation = {
  at: string;
  networks: NetworkReconciliation[];
  cash: { expected: Pesewas; counted: Pesewas; variance: Pesewas };
  pendingTransactionIds: string[];
  status: ReconciliationStatus;
};

/**
 * Compare our records with what the providers report and the cash the agent
 * counted. Pending transactions make the result incomplete: they could explain
 * a difference, so we never call it balanced while any are open.
 */
export function reconcile(
  ledger: AgentLedger,
  input: { reportedFloats: Record<AgentNetwork, Pesewas | null>; countedCash: Pesewas; now: Date },
): Reconciliation {
  const networks = AGENT_NETWORKS.map((network): NetworkReconciliation => {
    const expected = ledger.floats[network];
    const reported = input.reportedFloats[network];
    return { network, expected, reported, variance: reported === null ? null : pesewas(reported - expected) };
  });
  const cash = { expected: ledger.cash, counted: input.countedCash, variance: pesewas(input.countedCash - ledger.cash) };
  const pendingTransactionIds = ledger.transactions.filter((t) => t.status === "pending").map((t) => t.id);

  const anyVariance = cash.variance !== 0 || networks.some((n) => n.variance !== null && n.variance !== 0);
  const anyUnknown = pendingTransactionIds.length > 0 || networks.some((n) => n.reported === null);
  return {
    at: input.now.toISOString(),
    networks,
    cash,
    pendingTransactionIds,
    status: anyVariance ? "variance" : anyUnknown ? "incomplete" : "balanced",
  };
}
