/**
 * Smart automation rules (PRD §16-18, AUTO-001/002).
 *
 * First rule type: balance cap. "Keep only GH₵1,000 in MTN MoMo and send
 * everything above that to GCB Bank."
 *
 * Execution is deterministic: no AI is involved in deciding amounts. The engine
 * only decides and records planned transfers; sending them goes through the
 * normal transaction lifecycle and provider (with the rule's mandate).
 *
 * Safeguards (PRD §18.3):
 *  - Only the user can activate a rule, and only with a provider mandate reference.
 *  - A repeated incoming event (same event ID) runs rules at most once.
 *  - Rules that would move money in a circle are rejected.
 *  - Two balance caps on the same account conflict and are rejected.
 *  - Paused, suspended and expired-mandate rules never move money.
 *  - Per-transfer and daily limits are always respected.
 */

import { add, pesewas, subtract, ZERO, type Pesewas } from "./money.js";

export type RuleStatus = "draft" | "active" | "paused" | "suspended";

/** Who pays the transfer fee. */
export type FeeHandling =
  /** Fee comes out of the swept amount: the source stays exactly at the cap. */
  | "from_transfer"
  /** The full excess is sent and the fee is paid on top: the source ends below the cap by the fee. */
  | "from_source";

export type BalanceCapRule = {
  id: string;
  name: string;
  kind: "balance_cap";
  sourceAccountId: string;
  destinationAccountId: string;
  /** Keep at most this much in the source account. */
  maxBalance: Pesewas;
  /** Skip sweeps smaller than this (avoids paying a fee to move a few pesewas). */
  minTransfer: Pesewas;
  maxPerTransfer: Pesewas | null;
  dailyLimit: Pesewas | null;
  feeHandling: FeeHandling;
  status: RuleStatus;
  /** Lower number runs first. */
  priority: number;
  /** The provider's standing approval (mandate); null for a draft and for an "each time" rule. */
  mandateId: string | null;
  /** When the rule's approval ends: the mandate's expiry, or the end date the user chose. */
  mandateExpiresAt: string | null;
  /**
   * "each_time": the provider has no standing approvals (e.g. MTN MoMo here), so each transfer
   * is prepared and waits for the user to confirm it and approve the provider's own prompt.
   * Absent: a standing approval (mandate) authorises each transfer up to its ceiling.
   */
  approval?: "each_time";
};

export type AutomationRule = BalanceCapRule;

/** Money arrived in an account (from a provider notification). */
export type IncomingEvent = {
  eventId: string;
  accountId: string;
  amount: Pesewas;
  /** The account balance after this money arrived, as reported by the provider. */
  balanceAfter: Pesewas;
  at: string;
};

export type SkipReason =
  | "nothing_to_send"
  | "below_minimum"
  | "daily_limit_reached"
  | "fee_exceeds_excess"
  | "mandate_expired";

export type Execution = {
  id: string;
  ruleId: string;
  eventId: string;
  at: string;
  /** "planned": a transfer should now be submitted. "skipped": nothing moves. */
  status: "planned" | "skipped";
  amount: Pesewas;
  fee: Pesewas;
  reason: SkipReason | null;
};

export type AutomationState = {
  rules: AutomationRule[];
  processedEventIds: string[];
  executions: Execution[];
};

/** Quote a fee for moving `amount` between two accounts (from the provider). */
export type FeeQuote = (amount: Pesewas, rule: AutomationRule) => Pesewas;

export type AutomationError =
  | "invalid_rule"
  | "rule_not_found"
  | "ai_cannot_activate"
  | "mandate_required"
  | "mandate_expired"
  | "conflicting_rule"
  | "circular_rule"
  | "not_allowed";

export type AutomationResult<T> = { ok: true; value: T } | { ok: false; error: AutomationError; message: string };

export const EMPTY_STATE: AutomationState = { rules: [], processedEventIds: [], executions: [] };

const fail = <T>(error: AutomationError, message: string): AutomationResult<T> => ({ ok: false, error, message });

// ---------------------------------------------------------------------------
// Creating rules
// ---------------------------------------------------------------------------

export type BalanceCapInput = {
  id: string;
  name: string;
  sourceAccountId: string;
  destinationAccountId: string;
  maxBalance: Pesewas;
  minTransfer?: Pesewas;
  maxPerTransfer?: Pesewas | null;
  dailyLimit?: Pesewas | null;
  feeHandling?: FeeHandling;
  priority?: number;
};

/** New rules always start as drafts: nothing moves until the user activates them. */
export function createBalanceCapRule(input: BalanceCapInput): AutomationResult<BalanceCapRule> {
  if (input.sourceAccountId === input.destinationAccountId) {
    return fail("invalid_rule", "Source and destination must be different accounts.");
  }
  if (input.maxBalance < 0) return fail("invalid_rule", "The balance to keep cannot be negative.");
  if (input.minTransfer != null && input.minTransfer < 0) {
    return fail("invalid_rule", "Minimum transfer cannot be negative.");
  }
  if (input.maxPerTransfer != null && input.maxPerTransfer <= 0) {
    return fail("invalid_rule", "Maximum per transfer must be more than zero.");
  }
  if (input.dailyLimit != null && input.dailyLimit <= 0) {
    return fail("invalid_rule", "Daily limit must be more than zero.");
  }
  return {
    ok: true,
    value: {
      id: input.id,
      name: input.name,
      kind: "balance_cap",
      sourceAccountId: input.sourceAccountId,
      destinationAccountId: input.destinationAccountId,
      maxBalance: input.maxBalance,
      minTransfer: input.minTransfer ?? ZERO,
      maxPerTransfer: input.maxPerTransfer ?? null,
      dailyLimit: input.dailyLimit ?? null,
      feeHandling: input.feeHandling ?? "from_transfer",
      status: "draft",
      priority: input.priority ?? 100,
      mandateId: null,
      mandateExpiresAt: null,
    },
  };
}

export function addRule(state: AutomationState, rule: AutomationRule): AutomationState {
  // Replacing a rule (an edit) keeps its place in the list.
  const exists = state.rules.some((r) => r.id === rule.id);
  return { ...state, rules: exists ? state.rules.map((r) => (r.id === rule.id ? rule : r)) : [...state.rules, rule] };
}

// ---------------------------------------------------------------------------
// Activating, pausing, deleting
// ---------------------------------------------------------------------------

/** Returns the account IDs of a cycle among the given rules, or null. */
export function findCycle(rules: readonly AutomationRule[]): string[] | null {
  const edges = new Map<string, string[]>();
  for (const rule of rules) {
    edges.set(rule.sourceAccountId, [...(edges.get(rule.sourceAccountId) ?? []), rule.destinationAccountId]);
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const path: string[] = [];

  const visit = (node: string): string[] | null => {
    if (visiting.has(node)) return [...path.slice(path.indexOf(node)), node];
    if (done.has(node)) return null;
    visiting.add(node);
    path.push(node);
    for (const next of edges.get(node) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    visiting.delete(node);
    done.add(node);
    return null;
  };

  for (const start of edges.keys()) {
    const cycle = visit(start);
    if (cycle) return cycle;
  }
  return null;
}

/** Would turning this rule on clash with the rules already active? */
function checkCanRun(state: AutomationState, rule: AutomationRule): AutomationResult<true> {
  const others = state.rules.filter((r) => r.id !== rule.id && r.status === "active");
  const clash = others.find((r) => r.kind === rule.kind && r.sourceAccountId === rule.sourceAccountId);
  if (clash) {
    return fail("conflicting_rule", `"${clash.name}" already caps this account. Pause or delete it first.`);
  }
  const cycle = findCycle([...others, rule]);
  if (cycle) return fail("circular_rule", `These rules would move money in a circle: ${cycle.join(" → ")}.`);
  return { ok: true, value: true };
}

function replaceRule(state: AutomationState, rule: AutomationRule): AutomationState {
  return { ...state, rules: state.rules.map((r) => (r.id === rule.id ? rule : r)) };
}

export type Activation = {
  /** Only "user" may activate. The assistant can draft a rule but never switch it on. */
  actor: "user" | "ai";
  /** The provider's mandate reference, or null when the user approves each transfer ("each time"). */
  mandateId: string | null;
  mandateExpiresAt: string;
  now: Date;
};

export function activateRule(state: AutomationState, ruleId: string, activation: Activation): AutomationResult<AutomationState> {
  const rule = state.rules.find((r) => r.id === ruleId);
  if (!rule) return fail("rule_not_found", "No such rule.");
  if (activation.actor !== "user") {
    return fail("ai_cannot_activate", "Only the user can activate a rule. The assistant can only prepare it.");
  }
  if (rule.status !== "draft" && rule.status !== "suspended") {
    return fail("not_allowed", `A ${rule.status} rule cannot be activated. Use resume for paused rules.`);
  }
  if (activation.mandateId !== null && activation.mandateId.trim() === "") return fail("mandate_required", "A provider mandate reference is required.");
  if (Date.parse(activation.mandateExpiresAt) <= activation.now.getTime()) {
    return fail("mandate_expired", "The mandate has already expired.");
  }
  const candidate: AutomationRule = {
    ...rule,
    status: "active",
    mandateId: activation.mandateId,
    mandateExpiresAt: activation.mandateExpiresAt,
  };
  if (activation.mandateId === null) candidate.approval = "each_time";
  else delete candidate.approval;
  const can = checkCanRun(state, candidate);
  if (!can.ok) return can;
  return { ok: true, value: replaceRule(state, candidate) };
}

export function pauseRule(state: AutomationState, ruleId: string): AutomationResult<AutomationState> {
  const rule = state.rules.find((r) => r.id === ruleId);
  if (!rule) return fail("rule_not_found", "No such rule.");
  if (rule.status !== "active") return fail("not_allowed", `Only active rules can be paused (this one is ${rule.status}).`);
  return { ok: true, value: replaceRule(state, { ...rule, status: "paused" }) };
}

/** Resuming re-checks conflicts and loops: other rules may have changed meanwhile. */
export function resumeRule(state: AutomationState, ruleId: string, now: Date): AutomationResult<AutomationState> {
  const rule = state.rules.find((r) => r.id === ruleId);
  if (!rule) return fail("rule_not_found", "No such rule.");
  if (rule.status !== "paused") return fail("not_allowed", `Only paused rules can be resumed (this one is ${rule.status}).`);
  if (!rule.mandateExpiresAt || Date.parse(rule.mandateExpiresAt) <= now.getTime()) {
    return fail("mandate_expired", "The mandate has expired. Activate the rule again with a new mandate.");
  }
  const candidate: AutomationRule = { ...rule, status: "active" };
  const can = checkCanRun(state, candidate);
  if (!can.ok) return can;
  return { ok: true, value: replaceRule(state, candidate) };
}

/** Emergency pause (PRD §16): every active rule stops at once. */
export function pauseAll(state: AutomationState): AutomationState {
  return { ...state, rules: state.rules.map((r) => (r.status === "active" ? { ...r, status: "paused" } : r)) };
}

/** Deleting keeps execution history (for reconciliation), removes the rule. */
export function deleteRule(state: AutomationState, ruleId: string): AutomationResult<AutomationState> {
  if (!state.rules.some((r) => r.id === ruleId)) return fail("rule_not_found", "No such rule.");
  return { ok: true, value: { ...state, rules: state.rules.filter((r) => r.id !== ruleId) } };
}

// ---------------------------------------------------------------------------
// Deciding amounts
// ---------------------------------------------------------------------------

export type CapDecision =
  | { action: "transfer"; amount: Pesewas; fee: Pesewas; retained: Pesewas }
  | { action: "none"; reason: SkipReason; retained: Pesewas };

/**
 * The largest amount `a` such that a + fee(a) fits within `budget`.
 * Fees never go down as amounts go up, so we start from an estimate and adjust.
 */
function largestAffordable(budget: Pesewas, fee: (amount: Pesewas) => Pesewas): Pesewas | null {
  let amount = budget - fee(budget);
  if (amount <= 0) return null;
  while (amount > 0 && amount + fee(pesewas(amount)) > budget) amount -= 1;
  while (amount + 1 + fee(pesewas(amount + 1)) <= budget) amount += 1;
  return amount > 0 ? pesewas(amount) : null;
}

/**
 * How much a balance cap rule sends for a given balance.
 * `sentToday` is what this rule already planned today (for the daily limit).
 */
export function evaluateBalanceCap(
  rule: BalanceCapRule,
  balance: Pesewas,
  fee: (amount: Pesewas) => Pesewas,
  sentToday: Pesewas = ZERO,
): CapDecision {
  const excess = balance - rule.maxBalance;
  if (excess <= 0) return { action: "none", reason: "nothing_to_send", retained: balance };

  // The most we may move out of the source in total (amount + fee if the fee comes from the transfer).
  let budget = pesewas(excess);
  if (rule.maxPerTransfer !== null) budget = pesewas(Math.min(budget, rule.maxPerTransfer));
  if (rule.dailyLimit !== null) {
    const left = rule.dailyLimit - sentToday;
    if (left <= 0) return { action: "none", reason: "daily_limit_reached", retained: balance };
    budget = pesewas(Math.min(budget, left));
  }

  let amount: Pesewas;
  let charged: Pesewas;
  if (rule.feeHandling === "from_transfer") {
    const affordable = largestAffordable(budget, fee);
    if (affordable === null) return { action: "none", reason: "fee_exceeds_excess", retained: balance };
    amount = affordable;
    charged = fee(amount);
  } else {
    amount = budget;
    charged = fee(amount);
  }

  if (amount < rule.minTransfer) return { action: "none", reason: "below_minimum", retained: balance };
  return { action: "transfer", amount, fee: charged, retained: subtract(balance, add(amount, charged)) };
}

// ---------------------------------------------------------------------------
// Processing incoming money
// ---------------------------------------------------------------------------

/**
 * What this rule already used of its daily limit today, counted the same way
 * evaluateBalanceCap counts the current sweep: with "from_transfer" the fee is
 * part of what leaves the source, so it counts too.
 */
function sentTodayBy(state: AutomationState, rule: AutomationRule, at: string): Pesewas {
  const day = at.slice(0, 10);
  return state.executions
    .filter((e) => e.ruleId === rule.id && e.status === "planned" && e.at.slice(0, 10) === day)
    .reduce((total, e) => add(total, rule.feeHandling === "from_transfer" ? add(e.amount, e.fee) : e.amount), ZERO);
}

export type ProcessResult = { state: AutomationState; executions: Execution[]; duplicate: boolean };

/**
 * Run the rules for money that just arrived. Pure: returns the new state and
 * the executions it produced. A repeated event ID produces nothing.
 */
export function processIncoming(state: AutomationState, event: IncomingEvent, fee: FeeQuote): ProcessResult {
  if (state.processedEventIds.includes(event.eventId)) return { state, executions: [], duplicate: true };

  let rules = state.rules;
  let balance = event.balanceAfter;
  const executions: Execution[] = [];
  const candidates = state.rules
    .filter((r) => r.status === "active" && r.sourceAccountId === event.accountId)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  for (const rule of candidates) {
    const id = `${rule.id}:${event.eventId}`;
    const base = { id, ruleId: rule.id, eventId: event.eventId, at: event.at };

    if (!rule.mandateExpiresAt || Date.parse(rule.mandateExpiresAt) <= Date.parse(event.at)) {
      rules = rules.map((r) => (r.id === rule.id ? { ...r, status: "suspended" as const } : r));
      executions.push({ ...base, status: "skipped", amount: ZERO, fee: ZERO, reason: "mandate_expired" });
      continue;
    }

    const decision = evaluateBalanceCap(rule, balance, (a) => fee(a, rule), sentTodayBy(state, rule, event.at));
    if (decision.action === "transfer") {
      executions.push({ ...base, status: "planned", amount: decision.amount, fee: decision.fee, reason: null });
      balance = decision.retained;
    } else {
      executions.push({ ...base, status: "skipped", amount: ZERO, fee: ZERO, reason: decision.reason });
    }
  }

  return {
    state: {
      rules,
      processedEventIds: [...state.processedEventIds, event.eventId],
      executions: [...state.executions, ...executions],
    },
    executions,
    duplicate: false,
  };
}
