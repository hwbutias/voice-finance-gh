/**
 * Insights (INS-001). The screen talks to an InsightsBackend:
 *  - LocalInsights works out the numbers in this tab from DEMO history.
 *  - ApiInsights asks the dev server, which uses the payments made in the app,
 *    money received, and the demo user's DEMO history.
 * Either way the numbers come from the same tested core (src/insights.ts), and
 * no AI service is used.
 */

import {
  categoryOf,
  checkCorrection,
  insightSummary,
  ruleCategory,
  type InsightCategory,
  type InsightGap,
  type InsightPeriod,
  type InsightSummary,
  type Movement,
  type Totals,
  type Unusual,
} from "../../../src/insights.js";
import { demoMovements } from "../../../src/insights-demo.js";
import { pesewas } from "../../../src/money.js";
import { ApiClient, type Fetch } from "../api/client";

/** A movement as the list shows it: with its category, and whether the user changed it. */
export type MovementRow = Movement & { category: InsightCategory; ruleCategory: InsightCategory; corrected: boolean };

export type InsightsState = {
  period: InsightPeriod;
  summary: InsightSummary | null;
  /** The period's movements, newest first. */
  movements: MovementRow[];
  loaded: boolean;
  error: string | null;
};

/** One period's numbers and payments, for answering a question without changing the screen. */
export type PeriodData = { summary: InsightSummary; movements: MovementRow[] };

export interface InsightsBackend {
  readonly mode: "local" | "api";
  getState: () => InsightsState;
  subscribe: (listener: () => void) => () => void;
  load(period?: InsightPeriod): Promise<boolean>;
  /** Null if it couldn't be worked out (the error says why). */
  periodData(period: InsightPeriod): Promise<PeriodData | null>;
  /** Change a payment's category; null puts the rule's category back. */
  correct(id: string, category: InsightCategory | null): Promise<boolean>;
}

abstract class Observable {
  protected state: InsightsState = { period: "month", summary: null, movements: [], loaded: false, error: null };
  private readonly listeners = new Set<() => void>();
  getState = (): InsightsState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  protected set(patch: Partial<InsightsState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

/** In this browser tab: DEMO history, corrections kept until the tab closes. */
export class LocalInsights extends Observable implements InsightsBackend {
  readonly mode = "local" as const;
  private readonly all: Movement[];
  private readonly corrections = new Map<string, InsightCategory>();

  constructor(private readonly now: () => Date = () => new Date()) {
    super();
    this.all = demoMovements(this.now());
    this.compute(this.state.period);
  }

  private data(period: InsightPeriod): PeriodData {
    const summary = insightSummary(this.all, this.corrections, period, this.now());
    const movements = this.all
      .filter((m) => {
        const day = m.at.slice(0, 10);
        return day >= summary.range.from && day <= summary.range.to;
      })
      .reverse()
      .map((m) => ({ ...m, category: categoryOf(m, this.corrections), ruleCategory: ruleCategory(m), corrected: this.corrections.has(m.id) }));
    return { summary, movements };
  }

  private compute(period: InsightPeriod): void {
    this.set({ period, ...this.data(period), loaded: true, error: null });
  }

  async periodData(period: InsightPeriod): Promise<PeriodData | null> {
    return this.data(period);
  }

  async load(period: InsightPeriod = this.state.period): Promise<boolean> {
    this.compute(period);
    return true;
  }

  async correct(id: string, category: InsightCategory | null): Promise<boolean> {
    const checked = checkCorrection(this.all.find((m) => m.id === id), category);
    if (!checked.ok) return (this.set({ error: checked.message }), false);
    if (checked.category === null) this.corrections.delete(id);
    else this.corrections.set(id, checked.category);
    this.compute(this.state.period);
    return true;
  }
}

type TotalsView = { money_in_minor: number; money_out_minor: number; fees_minor: number; moved_between_own_accounts_minor: number; count_in: number; count_out: number };
type CategoryView = { category: InsightCategory; amount_minor: number; count: number; previous_minor: number };
type SummaryView = {
  from: string;
  to: string;
  previous_from: string;
  previous_to: string;
  totals: TotalsView;
  previous: TotalsView | null;
  spending: CategoryView[];
  income: CategoryView[];
  people: Array<{ name: string; amount_minor: number; count: number }>;
  recurring: Array<{ name: string; category: InsightCategory; typical_minor: number; months: number; typical_day: number; last_on: string }>;
  unusual: Array<
    | { kind: "large_payment"; movement_id: string; name: string | null; category: InsightCategory; amount_minor: number; typical_minor: number; on: string }
    | { kind: "category_up"; category: InsightCategory; amount_minor: number; previous_minor: number }
  >;
  gaps: Array<{ kind: InsightGap["kind"]; count?: number; amount_minor?: number; day?: string }>;
};
type MovementView = {
  id: string;
  at: string;
  direction: "in" | "out";
  amount_minor: number;
  fee_minor: number;
  account_id: string;
  account_name: string;
  counterparty: string | null;
  kind: Movement["kind"];
  bill_category: string | null;
  status: Movement["status"];
  suggested: InsightCategory | null;
  demo: boolean;
  category: InsightCategory;
  rule_category: InsightCategory;
  corrected: boolean;
};

const toTotals = (v: TotalsView): Totals => ({
  moneyIn: pesewas(v.money_in_minor),
  moneyOut: pesewas(v.money_out_minor),
  fees: pesewas(v.fees_minor),
  moved: pesewas(v.moved_between_own_accounts_minor),
  countIn: v.count_in,
  countOut: v.count_out,
});
const toCategory = (c: CategoryView) => ({ category: c.category, amount: pesewas(c.amount_minor), count: c.count, previous: pesewas(c.previous_minor) });
const toGap = (g: SummaryView["gaps"][number]): InsightGap =>
  g.kind === "pending" ? { kind: "pending", count: g.count ?? 0, amount: pesewas(g.amount_minor ?? 0) } : g.kind === "failed" ? { kind: "failed", count: g.count ?? 0 } : g.kind === "starts_after" ? { kind: "starts_after", day: g.day ?? "" } : { kind: g.kind };
const toUnusual = (u: SummaryView["unusual"][number]): Unusual =>
  u.kind === "large_payment"
    ? { kind: u.kind, movementId: u.movement_id, name: u.name, category: u.category, amount: pesewas(u.amount_minor), typical: pesewas(u.typical_minor), on: u.on }
    : { kind: u.kind, category: u.category, amount: pesewas(u.amount_minor), previous: pesewas(u.previous_minor) };

export const toSummary = (v: SummaryView): InsightSummary => ({
  range: { from: v.from, to: v.to },
  previousRange: { from: v.previous_from, to: v.previous_to },
  totals: toTotals(v.totals),
  previous: v.previous ? toTotals(v.previous) : null,
  spending: v.spending.map(toCategory),
  income: v.income.map(toCategory),
  people: v.people.map((p) => ({ name: p.name, amount: pesewas(p.amount_minor), count: p.count })),
  recurring: v.recurring.map((r) => ({ name: r.name, category: r.category, typical: pesewas(r.typical_minor), months: r.months, typicalDay: r.typical_day, lastOn: r.last_on })),
  unusual: v.unusual.map(toUnusual),
  gaps: v.gaps.map(toGap),
});

const toRow = (v: MovementView): MovementRow => ({
  id: v.id,
  at: v.at,
  direction: v.direction,
  amount: pesewas(v.amount_minor),
  fee: pesewas(v.fee_minor),
  accountId: v.account_id,
  accountName: v.account_name,
  counterparty: v.counterparty,
  kind: v.kind,
  billCategory: v.bill_category,
  status: v.status,
  suggested: v.suggested,
  demo: v.demo,
  category: v.category,
  ruleCategory: v.rule_category,
  corrected: v.corrected,
});

/** Numbers worked out on the dev API server. */
export class ApiInsights extends Observable implements InsightsBackend {
  readonly mode = "api" as const;
  private readonly client: ApiClient;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetchFn?: Fetch } = {}) {
    super();
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetchFn);
  }

  async periodData(period: InsightPeriod): Promise<PeriodData | null> {
    try {
      const q = `?period=${period}`;
      const [s, m] = await Promise.all([this.client.call<SummaryView>("GET", `/insights/summary${q}`), this.client.call<{ movements: MovementView[] }>("GET", `/insights/movements${q}`)]);
      if (!s.ok) return (this.set({ error: s.message, loaded: true }), null);
      if (!m.ok) return (this.set({ error: m.message, loaded: true }), null);
      return { summary: toSummary(s.body), movements: m.body.movements.map(toRow) };
    } catch {
      this.set({ error: "The dev API server can't be reached. Start it with npm run dev:full.", loaded: true });
      return null;
    }
  }

  async load(period: InsightPeriod = this.state.period): Promise<boolean> {
    const data = await this.periodData(period);
    if (!data) return false;
    this.set({ period, ...data, loaded: true, error: null });
    return true;
  }

  async correct(id: string, category: InsightCategory | null): Promise<boolean> {
    try {
      const r = await this.client.call("PUT", `/insights/movements/${encodeURIComponent(id)}/category`, { category });
      if (!r.ok) return (this.set({ error: r.message }), false);
      return this.load(this.state.period);
    } catch {
      this.set({ error: "The dev API server can't be reached. Start it with npm run dev:full." });
      return false;
    }
  }
}
