/**
 * Automation rules kept on the development API server (saved in its database).
 * Same shape as the in-browser AutomationStore, so the screens don't change.
 *
 * Differences from the in-browser demo, on purpose:
 *  - Balances come from the providers on the server (GET /balances).
 *  - A planned transfer is sent by the server as a payment under the rule's
 *    mandate. The history shows what happened: moved, waiting for the
 *    network, or not sent (and why).
 *  - "Money arrives" uses the dev-only /dev/incoming route (a stand-in for a
 *    provider notification).
 */

import { EMPTY_STATE, type BalanceCapRule, type Execution, type FeeHandling, type RuleStatus, type SkipReason } from "../../../src/automation.js";
import { pesewas, type Pesewas } from "../../../src/money.js";
import type { ProviderKind } from "../../../src/provider/types.js";
import { ApiClient, type ApiAnswer, type Fetch } from "../api/client";
import {
  readableMessage,
  type AutomationBackend,
  type CheckOutcome,
  type DemoAccountInfo,
  type DraftInput,
  type LogEntry,
  type PreviewDecision,
  type PreviewResult,
  type StoreState,
} from "./store";

type RuleView = {
  id: string;
  name: string;
  status: RuleStatus;
  source: { account_id: string };
  destination: { account_id: string };
  max_balance_minor: number;
  min_transfer_minor: number;
  max_per_transfer_minor: number | null;
  daily_limit_minor: number | null;
  fee_handling: FeeHandling;
  mandate: { id: string; expires_at: string | null } | null;
  /** "each_time": no standing approval at the provider; the user approves every transfer. */
  approval?: "standing" | "each_time";
  ends_at?: string | null;
};
type TransferView = { transaction_id: string | null; status: string | null; reason: string | null };
type ExecutionView = {
  id: string;
  rule_id: string;
  event_id: string;
  at: string;
  status: "planned" | "skipped";
  amount_minor: number;
  fee_minor: number;
  reason: SkipReason | null;
  transfer: TransferView | null;
};
type StateView = { rules: RuleView[]; executions: ExecutionView[] };
type DecisionView = { moves: true; amount_minor: number; fee_minor: number; keeps_minor: number } | { moves: false; reason: SkipReason; keeps_minor: number };
type PreviewView = {
  now: ({ balance_minor: number } & DecisionView) | null;
  scenarios: Array<{ start_minor: number; incoming_minor: number } & DecisionView>;
};
type IncomingView = { event_id: string; balance_after_minor: number; duplicate: boolean; executions: Execution[] };

const MANDATE_YEARS = 1;

export class ApiAutomationStore implements AutomationBackend {
  readonly mode = "api" as const;
  private state: StoreState = { automation: EMPTY_STATE, accounts: [], log: [], error: null, lastEvent: null };
  private readonly listeners = new Set<() => void>();
  private readonly client: ApiClient;
  private readonly now: () => Date;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetchFn?: Fetch; now?: () => Date } = {}) {
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetchFn);
    this.now = options.now ?? (() => new Date());
  }

  getState = (): StoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Fetch accounts, balances, rules and recent history from the server. False if it can't be reached. */
  async load(): Promise<boolean> {
    return this.guard(async () => {
      const [accounts, rules] = await Promise.all([
        this.client.call<{ accounts: Array<{ id: string; name: string; kind: ProviderKind }> }>("GET", "/accounts"),
        this.client.call<StateView>("GET", "/automation/rules"),
      ]);
      if (!accounts.ok) return this.fail(accounts);
      if (!rules.ok) return this.fail(rules);
      this.set({ accounts: accounts.body.accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: pesewas(0) })) });
      this.applyState(rules.body);
      // History from the server: what the rules decided (newest first).
      this.set({ log: rules.body.executions.map((e) => this.executionEntry(e)), error: null });
      await this.refreshBalances();
      return true;
    });
  }

  accountName(id: string): string {
    return this.state.accounts.find((a) => a.id === id)?.name ?? id;
  }

  ruleName(id: string): string {
    return this.state.automation.rules.find((r) => r.id === id)?.name ?? id;
  }

  clearError(): void {
    this.set({ error: null });
  }

  async preview(input: DraftInput): Promise<PreviewResult> {
    try {
      const r = await this.client.call<PreviewView>("POST", "/automation/rules/preview", toBody(input));
      if (!r.ok) return { ok: false, message: this.readable(r.message) };
      return {
        ok: true,
        now: r.body.now ? { balance: pesewas(r.body.now.balance_minor), decision: toDecision(r.body.now) } : null,
        scenarios: r.body.scenarios.map((s) => ({ start: pesewas(s.start_minor), incoming: pesewas(s.incoming_minor), decision: toDecision(s) })),
      };
    } catch {
      return { ok: false, message: "The server can't be reached, so there's no preview." };
    }
  }

  async saveDraft(input: DraftInput, editingId?: string): Promise<string | null> {
    return this.guard(async () => {
      const before = new Set(this.state.automation.rules.map((r) => r.id));
      const wasLive = editingId !== undefined && this.state.automation.rules.some((r) => r.id === editingId && r.status !== "draft");
      const r = editingId
        ? await this.client.call<StateView>("PUT", `/automation/rules/${encodeURIComponent(editingId)}`, toBody(input))
        : await this.client.call<StateView>("POST", "/automation/rules", toBody(input));
      if (!r.ok) return this.fail(r, null);
      this.applyState(r.body);
      if (wasLive) this.log({ kind: "edited", at: this.at(), ruleName: input.name });
      this.set({ error: null });
      return editingId ?? r.body.rules.find((rule) => !before.has(rule.id))?.id ?? null;
    }, null);
  }

  /** The user approves: the server asks the provider for a mandate, then switches the rule on. */
  async activate(ruleId: string): Promise<boolean> {
    return this.guard(async () => {
      const expires = new Date(this.now());
      expires.setFullYear(expires.getFullYear() + MANDATE_YEARS);
      const r = await this.client.call<StateView>("POST", `/automation/rules/${encodeURIComponent(ruleId)}/activate`, { mandate_expires_at: expires.toISOString() });
      if (!r.ok) return this.fail(r);
      this.applyState(r.body);
      this.log({ kind: "activated", at: this.at(), ruleName: this.ruleName(ruleId) });
      return true;
    });
  }

  async pause(ruleId: string): Promise<void> {
    await this.action("POST", `/automation/rules/${encodeURIComponent(ruleId)}/pause`, { kind: "paused", at: this.at(), ruleName: this.ruleName(ruleId) });
  }

  async resume(ruleId: string): Promise<void> {
    await this.action("POST", `/automation/rules/${encodeURIComponent(ruleId)}/resume`, { kind: "resumed", at: this.at(), ruleName: this.ruleName(ruleId) });
  }

  async remove(ruleId: string): Promise<void> {
    await this.action("DELETE", `/automation/rules/${encodeURIComponent(ruleId)}`, { kind: "deleted", at: this.at(), ruleName: this.ruleName(ruleId) });
  }

  async emergencyPause(): Promise<void> {
    await this.action("POST", "/automation/pause-all", { kind: "paused_all", at: this.at() });
  }

  async receive(accountId: string, amount: Pesewas): Promise<void> {
    await this.guard(async () => {
      const r = await this.client.call<IncomingView>("POST", "/dev/incoming", { account_id: accountId, amount_minor: amount });
      if (!r.ok) return this.fail(r);
      const at = this.at();
      this.set({ lastEvent: { eventId: r.body.event_id, accountId, amount, balanceAfter: pesewas(r.body.balance_after_minor), at } });
      this.log({ kind: "incoming", at, accountName: this.accountName(accountId), amount });
      await this.afterNotice(r.body);
      return true;
    });
  }

  async resendLastEvent(): Promise<void> {
    await this.guard(async () => {
      const r = await this.client.call<IncomingView>("POST", "/dev/incoming/resend-last");
      if (!r.ok) return this.fail(r);
      await this.afterNotice(r.body);
      return true;
    });
  }

  async checkNow(ruleId: string, balance: Pesewas): Promise<CheckOutcome> {
    return this.guard<CheckOutcome>(async () => {
      const r = await this.client.call<{ executions: Execution[]; transfers: Array<{ transactionId: string | null }> }>(
        "POST",
        `/automation/rules/${encodeURIComponent(ruleId)}/check`,
        { balance_minor: balance },
      );
      if (!r.ok && r.error === "transfer_waiting" && typeof r.body.transaction_id === "string") {
        return { ok: true, transactionId: r.body.transaction_id, amount: null, reason: null, alreadyWaiting: true };
      }
      if (!r.ok) return this.fail(r, { ok: false });
      this.set({ error: null });
      await this.afterNotice({ event_id: "", balance_after_minor: balance, duplicate: false, executions: r.body.executions });
      const planned = r.body.executions.find((e) => e.status === "planned");
      return {
        ok: true,
        transactionId: planned ? (r.body.transfers.find((t) => t.transactionId)?.transactionId ?? null) : null,
        amount: planned?.amount ?? null,
        reason: planned ? null : (r.body.executions[0]?.reason ?? "nothing_to_send"),
      };
    }, { ok: false });
  }

  // ---- helpers ------------------------------------------------------------------

  private async afterNotice(body: IncomingView): Promise<void> {
    if (body.duplicate) this.log({ kind: "duplicate", at: this.at() });
    // The server's view of these executions includes what happened to each transfer.
    const rules = await this.client.call<StateView>("GET", "/automation/rules");
    if (rules.ok) {
      this.applyState(rules.body); // a rule can be suspended by the run (e.g. expired mandate)
      const views = new Map(rules.body.executions.map((e) => [e.id, e]));
      for (const e of body.executions) {
        const view = views.get(e.id);
        if (view) this.log(this.executionEntry(view));
      }
    }
    await this.refreshBalances();
    this.set({ error: null });
  }

  private async refreshBalances(): Promise<void> {
    const r = await this.client.call<{ accounts: Array<{ account_id: string; status: string; available_minor?: number }> }>("GET", "/balances");
    if (!r.ok) return;
    const balances = new Map(r.body.accounts.map((b) => [b.account_id, b.available_minor]));
    this.set({ accounts: this.state.accounts.map((a): DemoAccountInfo => ({ ...a, balance: pesewas(balances.get(a.id) ?? a.balance) })) });
  }

  private async action(method: string, path: string, entry: LogEntry): Promise<void> {
    await this.guard(async () => {
      const r = await this.client.call<StateView>(method, path);
      if (!r.ok) return this.fail(r);
      this.applyState(r.body);
      this.log(entry);
      this.set({ error: null });
      return true;
    });
  }

  private applyState(view: StateView): void {
    const rules = view.rules.map(
      (r, i): BalanceCapRule => ({
        id: r.id,
        name: r.name,
        kind: "balance_cap",
        sourceAccountId: r.source.account_id,
        destinationAccountId: r.destination.account_id,
        maxBalance: pesewas(r.max_balance_minor),
        minTransfer: pesewas(r.min_transfer_minor),
        maxPerTransfer: r.max_per_transfer_minor === null ? null : pesewas(r.max_per_transfer_minor),
        dailyLimit: r.daily_limit_minor === null ? null : pesewas(r.daily_limit_minor),
        feeHandling: r.fee_handling,
        status: r.status,
        priority: i,
        mandateId: r.mandate?.id ?? null,
        mandateExpiresAt: r.mandate?.expires_at ?? r.ends_at ?? null,
        ...(r.approval === "each_time" ? { approval: "each_time" as const } : {}),
      }),
    );
    this.set({ automation: { ...this.state.automation, rules } });
  }

  private executionEntry(e: ExecutionView): LogEntry {
    const rule = this.state.automation.rules.find((r) => r.id === e.rule_id);
    const ruleName = rule?.name ?? "A deleted rule";
    if (e.status !== "planned") return { kind: "skipped", at: e.at, ruleName, reason: e.reason ?? "" };
    const { result, reason } = transferResult(e.transfer);
    return {
      kind: "planned",
      at: e.at,
      ruleName,
      amount: pesewas(e.amount_minor),
      fee: pesewas(e.fee_minor),
      destinationName: rule ? this.accountName(rule.destinationAccountId) : "",
      result,
      ...(reason ? { reason } : {}),
    };
  }

  /** Newest first, like the in-browser store. */
  private log(entry: LogEntry): void {
    this.set({ log: [entry, ...this.state.log] });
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
    this.set({ error: this.readable(r.message) });
    return value;
  }

  private readable(message: string): string {
    return readableMessage(message, this.state.accounts);
  }

  private set(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private at(): string {
    return this.now().toISOString();
  }
}

function toBody(input: DraftInput) {
  return {
    name: input.name,
    source_account_id: input.sourceAccountId,
    destination_account_id: input.destinationAccountId,
    max_balance_minor: input.maxBalance,
    ...(input.minTransfer === undefined ? {} : { min_transfer_minor: input.minTransfer }),
    ...(input.maxPerTransfer === undefined ? {} : { max_per_transfer_minor: input.maxPerTransfer }),
    ...(input.dailyLimit === undefined ? {} : { daily_limit_minor: input.dailyLimit }),
    ...(input.feeHandling === undefined ? {} : { fee_handling: input.feeHandling }),
  };
}

function toDecision(d: DecisionView): PreviewDecision {
  return d.moves
    ? { moves: true, amount: pesewas(d.amount_minor), fee: pesewas(d.fee_minor), keeps: pesewas(d.keeps_minor) }
    : { moves: false, reason: d.reason, keeps: pesewas(d.keeps_minor) };
}

/** What happened to a planned transfer, from its payment's status. */
function transferResult(t: TransferView | null): { result: Extract<LogEntry, { kind: "planned" }>["result"]; reason: string | null } {
  if (!t) return { result: "planned", reason: null };
  if (t.status === "successful") return { result: "moved", reason: null };
  if (t.status === null || t.status === "cancelled" || t.status === "failed" || t.status === "expired") {
    return { result: "not_sent", reason: t.reason ?? (t.status === "failed" ? "failed" : null) };
  }
  return { result: "waiting", reason: null }; // authorised (waiting to send), submitted, processing, pending, unknown
}
