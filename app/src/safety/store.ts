/**
 * Safety (FRAUD-001 part 2): pausing sending money, and scam reports.
 *
 *  - ApiSafety: the dev API server (GET /safety, POST /safety/pause, /resume, /reports).
 *    It also pauses sending on its own after declined approvals, and tells the user.
 *  - LocalSafety: the in-browser demo. One instance is shared by the demo's
 *    payments, bills and cash, so a pause stops all of them. It keeps nothing
 *    after a reload and sends reports nowhere (there is no review team here).
 *
 * The user can end only their own pause. An automatic one ends on its own (or
 * when an authorised reviewer lifts it, on the server).
 */

import { AUTO_PAUSE_MINUTES, DECLINE_MINUTES, pauseEnds, shouldAutoPause, type Pause, type PauseDuration } from "../../../src/risk.js";
import { ApiClient } from "../api/client";

export type FraudReason = "scam_warning" | "pressured" | "unknown_person" | "account_misuse" | "other";
export type SafetyReport = { id: string; reason: FraudReason; transactionId: string | null; status: "open" | "reviewed"; createdAt: string };
export type SafetyState = { loaded: boolean; pause: Pause | null; reports: SafetyReport[]; busy: boolean; error: string | null };
export type SafetyAnswer = { ok: true; stopped?: boolean } | { ok: false; error: string };

export interface SafetyBackend {
  readonly mode: "local" | "api";
  getState: () => SafetyState;
  subscribe: (listener: () => void) => () => void;
  load(): Promise<void>;
  pause(duration: PauseDuration): Promise<SafetyAnswer>;
  resume(): Promise<SafetyAnswer>;
  report(reason: FraudReason, transactionId?: string): Promise<SafetyAnswer>;
}

const INITIAL: SafetyState = { loaded: false, pause: null, reports: [], busy: false, error: null };

abstract class Store {
  protected state: SafetyState = INITIAL;
  private readonly listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  protected set(change: Partial<SafetyState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }
}

export class LocalSafety extends Store implements SafetyBackend {
  readonly mode = "local" as const;
  private pauses: Pause[] = [];
  private declines: number[] = [];
  private counter = 0;
  constructor(private readonly now: () => Date = () => new Date()) {
    super();
  }

  /** The pause in force now (an automatic one first). Used by the demo's payments, bills and cash. */
  activePause(): Pause | null {
    const at = this.now().getTime();
    const live = this.pauses.filter((p) => p.endsAt === null || Date.parse(p.endsAt) > at);
    return live.find((p) => p.kind === "automatic") ?? live[0] ?? null;
  }

  /** Declined approvals in the last DECLINE_MINUTES (for the payment checks). */
  recentDeclines(): number {
    const since = this.now().getTime() - DECLINE_MINUTES * 60_000;
    return this.declines.filter((t) => t > since).length;
  }

  /** A payment was declined on the provider's prompt: pause after several, as the server does. */
  declined(): void {
    this.declines.push(this.now().getTime());
    if (!shouldAutoPause(this.recentDeclines()) || this.activePause()?.kind === "automatic") return;
    const at = this.now();
    this.pauses.unshift({ id: `PZ-${++this.counter}`, kind: "automatic", reason: "repeated_declines", startedAt: at.toISOString(), endsAt: new Date(at.getTime() + AUTO_PAUSE_MINUTES * 60_000).toISOString() });
    this.set({ pause: this.activePause() });
  }

  /** A report made from a payment's warning (the gateway calls this). */
  addReport(reason: FraudReason, transactionId: string | null): SafetyReport {
    const report: SafetyReport = { id: `FR-DEMO-${++this.counter}`, reason, transactionId, status: "open", createdAt: this.now().toISOString() };
    this.set({ reports: [report, ...this.state.reports] });
    return report;
  }

  async load() {
    this.set({ loaded: true, pause: this.activePause(), error: null });
  }

  async pause(duration: PauseDuration): Promise<SafetyAnswer> {
    if (this.activePause()) return { ok: false, error: "already_paused" };
    const at = this.now();
    this.pauses.unshift({ id: `PZ-${++this.counter}`, kind: "self", reason: "user_request", startedAt: at.toISOString(), endsAt: pauseEnds(duration, at) });
    this.set({ pause: this.activePause(), error: null });
    return { ok: true };
  }

  async resume(): Promise<SafetyAnswer> {
    const current = this.activePause();
    if (current?.kind === "automatic") return { ok: false, error: "automatic_pause" };
    this.pauses = this.pauses.filter((p) => p !== current);
    this.set({ pause: this.activePause(), error: null });
    return { ok: true };
  }

  async report(reason: FraudReason, transactionId?: string): Promise<SafetyAnswer> {
    this.addReport(reason, transactionId ?? null);
    return { ok: true, stopped: false };
  }
}

type PauseRow = { id: string; kind: Pause["kind"]; reason: Pause["reason"]; started_at: string; ends_at: string | null };
type ReportRow = { id: string; reason: FraudReason; transaction_id: string | null; status: "open" | "reviewed"; created_at: string };
const pauseOf = (p: PauseRow | null): Pause | null => (p ? { id: p.id, kind: p.kind, reason: p.reason, startedAt: p.started_at, endsAt: p.ends_at } : null);
const reportOf = (r: ReportRow): SafetyReport => ({ id: r.id, reason: r.reason, transactionId: r.transaction_id, status: r.status, createdAt: r.created_at });

export class ApiSafety extends Store implements SafetyBackend {
  readonly mode = "api" as const;
  constructor(private readonly client = new ApiClient()) {
    super();
  }

  async load() {
    const r = await this.client.call<{ pause: PauseRow | null; reports: ReportRow[] }>("GET", "/safety");
    if (r.ok) this.set({ loaded: true, pause: pauseOf(r.body.pause), reports: r.body.reports.map(reportOf), error: null });
    else this.set({ loaded: true, error: r.error });
  }

  private async act(path: string, body?: unknown): Promise<SafetyAnswer> {
    this.set({ busy: true });
    const r = await this.client.call<{ pause?: PauseRow | null; stopped?: boolean }>("POST", path, body);
    this.set({ busy: false });
    await this.load();
    return r.ok ? { ok: true, ...(r.body.stopped !== undefined ? { stopped: r.body.stopped } : {}) } : { ok: false, error: r.error };
  }

  pause(duration: PauseDuration) {
    return this.act("/safety/pause", { duration });
  }
  resume() {
    return this.act("/safety/resume");
  }
  report(reason: FraudReason, transactionId?: string) {
    return this.act("/safety/reports", { reason, ...(transactionId ? { transaction_id: transactionId } : {}) });
  }
}
