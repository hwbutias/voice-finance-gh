/**
 * Prototype store for automation rules. Every decision comes from the tested
 * engine (src/automation.ts); mandates and fees come from the mock providers.
 *
 * Simplification for the demo: planned sweeps are applied straight to demo
 * balances. In the real product each sweep goes through the transaction
 * lifecycle and provider, using the rule's mandate.
 */

import {
  activateRule,
  addRule,
  createBalanceCapRule,
  deleteRule,
  EMPTY_STATE,
  pauseAll,
  pauseRule,
  processIncoming,
  resumeRule,
  type AutomationState,
  type BalanceCapInput,
  type BalanceCapRule,
  type IncomingEvent,
} from "../../../src/automation.js";
import { add, cedis, subtract, type Pesewas } from "../../../src/money.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { calculateFee, MockProvider, type MockProviderConfig } from "../../../src/provider/mock.js";
import type { ProviderKind } from "../../../src/provider/types.js";

export type DemoAccountInfo = { id: string; name: string; kind: ProviderKind; balance: Pesewas };

export type LogEntry =
  | { kind: "incoming"; at: string; accountName: string; amount: Pesewas }
  | { kind: "planned"; at: string; ruleName: string; amount: Pesewas; fee: Pesewas; destinationName: string }
  | { kind: "skipped"; at: string; ruleName: string; reason: string }
  | { kind: "duplicate"; at: string }
  | { kind: "activated" | "paused" | "resumed" | "deleted" | "edited"; at: string; ruleName: string }
  | { kind: "paused_all"; at: string };

export type StoreState = {
  automation: AutomationState;
  accounts: DemoAccountInfo[];
  log: LogEntry[];
  /** The last action's error, shown on screen. */
  error: string | null;
  lastEvent: IncomingEvent | null;
};

export type DraftInput = Omit<BalanceCapInput, "id">;

const MANDATE_YEARS = 1;

export class AutomationStore {
  private state: StoreState;
  private readonly listeners = new Set<() => void>();
  private readonly providers = new Map<string, { provider: MockProvider; config: MockProviderConfig }>();
  private readonly now: () => Date;
  private counter = 0;
  private seeded = false;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
    const accounts: DemoAccountInfo[] = [];
    for (const config of DEMO_PROVIDERS) {
      const provider = new MockProvider(config);
      for (const account of config.accounts) {
        this.providers.set(account.id, { provider, config });
        accounts.push({ id: account.id, name: account.displayName, kind: config.kind, balance: account.balance });
      }
    }
    this.state = { automation: EMPTY_STATE, accounts, log: [], error: null, lastEvent: null };
  }

  /** The spec's example rule, already active (used to seed the prototype). */
  async seedDemoRule(): Promise<void> {
    if (this.seeded) return; // React StrictMode runs effects twice in development
    this.seeded = true;
    const id = this.saveDraft({
      name: "Wallet Balance Protection",
      sourceAccountId: "mtn-momo-main",
      destinationAccountId: "gcb-savings",
      maxBalance: cedis(1_000),
      feeHandling: "from_transfer",
    });
    if (id) await this.activate(id);
    this.set({ log: [] });
  }

  getState = (): StoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  accountName(id: string): string {
    return this.state.accounts.find((a) => a.id === id)?.name ?? id;
  }

  ruleName(id: string): string {
    return this.state.automation.rules.find((r) => r.id === id)?.name ?? id;
  }

  /** The fee the source provider would charge for a sweep of `amount`. */
  feeFor(sourceAccountId: string, amount: Pesewas): Pesewas {
    const entry = this.providers.get(sourceAccountId);
    return entry ? calculateFee(amount, entry.config.fee) : (0 as Pesewas);
  }

  clearError(): void {
    this.set({ error: null });
  }

  /**
   * Save a new rule, or an edit, as a draft. Editing an active rule switches it
   * off until the user approves it again: its mandate covered the old settings.
   * Returns the rule ID, or null with an error set.
   */
  saveDraft(input: DraftInput, editingId?: string): string | null {
    const id = editingId ?? `rule-${++this.counter}`;
    const created = createBalanceCapRule({ ...input, id });
    if (!created.ok) {
      this.set({ error: created.message });
      return null;
    }
    // An edit replaces the rule as a draft. If it was approved before, cancel the old mandate:
    // it covered the old settings.
    const previous = editingId ? this.state.automation.rules.find((r) => r.id === editingId) : undefined;
    if (previous?.mandateId) void this.providers.get(previous.sourceAccountId)?.provider.revokeMandate(previous.mandateId);
    const wasLive = previous !== undefined && previous.status !== "draft";
    const entry: LogEntry[] = wasLive ? [{ kind: "edited", at: this.at(), ruleName: input.name }] : [];
    this.set({ automation: addRule(this.state.automation, created.value), error: null, log: [...entry, ...this.state.log] });
    return id;
  }

  /** Ask the source provider for a mandate (simulated approval), then activate as the user. */
  async activate(ruleId: string): Promise<boolean> {
    const rule = this.state.automation.rules.find((r) => r.id === ruleId);
    const entry = rule ? this.providers.get(rule.sourceAccountId) : undefined;
    if (!rule || !entry) return this.error("Rule or account not found.");

    const expires = new Date(this.now());
    expires.setFullYear(expires.getFullYear() + MANDATE_YEARS);
    const mandate = await entry.provider.createMandate({
      sourceAccountId: rule.sourceAccountId,
      maxAmountPerDebit: rule.maxPerTransfer ?? rule.dailyLimit ?? cedis(10_000),
      expiresAt: expires.toISOString(),
    });
    if (!mandate.ok) {
      return this.error(
        mandate.error === "unsupported_capability"
          ? `${entry.config.providerName} doesn't support automatic transfers (mandates) yet, so this rule can't run.`
          : mandate.message,
      );
    }

    const result = activateRule(this.state.automation, ruleId, {
      actor: "user",
      mandateId: mandate.value.mandateId,
      mandateExpiresAt: expires.toISOString(),
      now: this.now(),
    });
    if (!result.ok) {
      await entry.provider.revokeMandate(mandate.value.mandateId); // don't leave an unused mandate behind
      return this.error(result.message);
    }
    this.set({ automation: result.value, error: null, log: [{ kind: "activated", at: this.at(), ruleName: rule.name }, ...this.state.log] });
    return true;
  }

  pause(ruleId: string): void {
    const result = pauseRule(this.state.automation, ruleId);
    if (!result.ok) return void this.error(result.message);
    this.set({ automation: result.value, error: null, log: [{ kind: "paused", at: this.at(), ruleName: this.ruleName(ruleId) }, ...this.state.log] });
  }

  resume(ruleId: string): void {
    const result = resumeRule(this.state.automation, ruleId, this.now());
    if (!result.ok) return void this.error(result.message);
    this.set({ automation: result.value, error: null, log: [{ kind: "resumed", at: this.at(), ruleName: this.ruleName(ruleId) }, ...this.state.log] });
  }

  remove(ruleId: string): void {
    const name = this.ruleName(ruleId);
    const rule = this.state.automation.rules.find((r) => r.id === ruleId);
    const result = deleteRule(this.state.automation, ruleId);
    if (!result.ok) return void this.error(result.message);
    if (rule?.mandateId) void this.providers.get(rule.sourceAccountId)?.provider.revokeMandate(rule.mandateId);
    this.set({ automation: result.value, error: null, log: [{ kind: "deleted", at: this.at(), ruleName: name }, ...this.state.log] });
  }

  emergencyPause(): void {
    this.set({ automation: pauseAll(this.state.automation), error: null, log: [{ kind: "paused_all", at: this.at() }, ...this.state.log] });
  }

  /** Demo: money arrives in an account, as a provider notification would report it. */
  receive(accountId: string, amount: Pesewas): void {
    const account = this.state.accounts.find((a) => a.id === accountId);
    if (!account) return;
    const balanceAfter = add(account.balance, amount);
    const event: IncomingEvent = { eventId: `DEMO-EVENT-${++this.counter}`, accountId, amount, balanceAfter, at: this.at() };
    this.set({ accounts: this.withBalance(accountId, balanceAfter), lastEvent: event });
    this.process(event, [{ kind: "incoming", at: event.at, accountName: account.name, amount }]);
  }

  /** Demo: the provider sends the same notification again. The engine must ignore it. */
  resendLastEvent(): void {
    if (this.state.lastEvent) this.process(this.state.lastEvent, []);
  }

  // ---- helpers ------------------------------------------------------------------

  private process(event: IncomingEvent, entries: LogEntry[]): void {
    const result = processIncoming(this.state.automation, event, (amount, rule) => this.feeFor(rule.sourceAccountId, amount));
    if (result.duplicate) {
      this.set({ log: [{ kind: "duplicate", at: this.at() }, ...this.state.log], error: null });
      return;
    }
    let accounts = this.state.accounts;
    const log = [...entries];
    for (const execution of result.executions) {
      const rule = result.state.rules.find((r) => r.id === execution.ruleId) as BalanceCapRule | undefined;
      const ruleName = rule?.name ?? execution.ruleId;
      if (execution.status === "planned" && rule) {
        // Demo: apply the sweep to balances directly (see the note at the top).
        accounts = this.move(accounts, rule.sourceAccountId, rule.destinationAccountId, execution.amount, execution.fee);
        log.push({ kind: "planned", at: execution.at, ruleName, amount: execution.amount, fee: execution.fee, destinationName: this.accountName(rule.destinationAccountId) });
      } else {
        log.push({ kind: "skipped", at: execution.at, ruleName, reason: execution.reason ?? "" });
      }
    }
    this.set({ automation: result.state, accounts, log: [...log.reverse(), ...this.state.log], error: null });
  }

  private move(accounts: DemoAccountInfo[], from: string, to: string, amount: Pesewas, fee: Pesewas): DemoAccountInfo[] {
    return accounts.map((a) =>
      a.id === from ? { ...a, balance: subtract(a.balance, add(amount, fee)) } : a.id === to ? { ...a, balance: add(a.balance, amount) } : a,
    );
  }

  private withBalance(id: string, balance: Pesewas): DemoAccountInfo[] {
    return this.state.accounts.map((a) => (a.id === id ? { ...a, balance } : a));
  }

  private error(message: string): false {
    // Show account names, not internal IDs ("mtn-momo-main → gcb-savings" → "MTN MoMo → GCB Savings").
    let readable = message;
    for (const account of this.state.accounts) readable = readable.split(account.id).join(account.name);
    this.set({ error: readable });
    return false;
  }

  private at(): string {
    return this.now().toISOString();
  }
}
