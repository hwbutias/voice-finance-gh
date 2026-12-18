/**
 * Activity (PRD §7 Activity tab, §36.1 status recovery).
 *
 * Two backends with the same shape:
 *  - LocalActivityStore: the in-browser demo list (static samples, labelled DEMO).
 *  - ApiActivityStore: real history from the dev API server. When it loads,
 *    it first asks the providers about payments that were still in progress
 *    (the app may have closed mid-payment). It only asks; it never re-sends.
 */

import type { HistoryEntry, TransactionStatus } from "../../../src/lifecycle.js";
import { pesewas, type Pesewas } from "../../../src/money.js";
import type { Receipt } from "../../../src/receipts.js";
import { ApiClient } from "../api/client";
import { DEMO_ACTIVITY, type ActivityItem } from "../demo";

/** A payment as the server returns it (GET /transactions). */
const UNREACHABLE = "Couldn't reach the server. Check your connection and try again.";

export type PaymentView = {
  id: string;
  status: TransactionStatus;
  amount_minor: number;
  fee_minor: number | null;
  total_minor: number | null;
  source: { account_id: string; name: string; masked: string } | null;
  recipient: { name: string | null; network: string | null; phone_masked: string | null };
  /** Transfers to a bank account (REC-07): the bank and the last digits only. */
  bank?: { bank_name: string | null; account_masked: string };
  provider_reference: string | null;
  retry_safe: boolean;
  next_step: string | null;
  history: HistoryEntry[];
  created_at: string;
  updated_at: string;
  /** Bills, airtime and data: which biller, and a DEMO token for prepaid electricity once paid. */
  /** Cash with an agent (CASH-001). */
  cash?: { kind: "cash_out" | "cash_in"; agent_code: string; agent_name: string; agent_area: string; customer_reference: string; release_cash: boolean };
  /** Issued once the provider confirmed success. */
  receipt?: { number: string; issued_at: string } | null;
  bill?: { biller_name: string; customer_name: string | null; reference_masked: string | null; bundle: { label: string } | null; token: { value: string } | null };
  /** Made by one of the user's rules; "each_time" ones wait for the user to confirm and approve. */
  automatic?: { rule_name: string; approval: "standing" | "each_time" };
};

/** One step of approving a rule's transfer ("approve each time"). */
export type ApprovalStep =
  | { ok: true; payment: PaymentView; instructions?: string | null; simulated?: boolean; waiting?: boolean }
  | { ok: false; error: string; message: string; payment?: PaymentView };

/** What happened when the app came back (status recovery). */
export type Recovery = { checked: number; finished: number; stillWaiting: number; unreachable: number };

export type ActivityState = {
  loaded: boolean;
  /** "demo": static samples; "live": from the server. */
  source: "demo" | "live";
  items: ActivityItem[];
  payments: Record<string, PaymentView>;
  recovery: Recovery | null;
  checking: boolean;
  error: string | null;
};

export interface ActivityBackend {
  subscribe: (listener: () => void) => () => void;
  getState: () => ActivityState;
  /** Check unfinished payments with their providers, then load the history. */
  load(): Promise<void>;
  /** Ask the provider about one payment again ("Check status"). */
  checkStatus(id: string): Promise<void>;
  /** A successful payment's receipt (TXN-07); null if none. */
  receipt(id: string): Promise<Receipt | null>;
  /** Load one payment (e.g. opened from a notice) even if it isn't in the list. */
  open(id: string): Promise<void>;
  /**
   * A rule's transfer waiting for the user: confirm exactly what they saw, then start the
   * provider's own prompt. If the fee quote ran out meanwhile, it is quoted again and the
   * user is asked to confirm the new one (error "quote_expired", with the fresh payment).
   */
  confirmTransfer(id: string): Promise<ApprovalStep>;
  /** After the user approved on the provider's prompt. The provider refuses until they have. */
  submitTransfer(id: string): Promise<ApprovalStep>;
  cancelTransfer(id: string): Promise<ApprovalStep>;
}

/** Payments that reached the provider (or ended): drafts the user never sent are not history. */
const SHOWN: readonly TransactionStatus[] = ["submitted", "processing", "pending", "unknown", "successful", "failed", "reversed", "disputed"];
/** A rule's transfer waiting for the user's confirmation or approval is shown too, so it isn't missed. */
const WAITING_FOR_USER: readonly TransactionStatus[] = ["awaiting_confirmation", "awaiting_authentication"];
const shown = (p: PaymentView) => SHOWN.includes(p.status) || (p.automatic?.approval === "each_time" && WAITING_FOR_USER.includes(p.status));
/** A rule's transfer the user still has to confirm or approve. */
export const waitsForUser = (p: PaymentView) => p.automatic?.approval === "each_time" && WAITING_FOR_USER.includes(p.status);
const IN_FLIGHT: readonly TransactionStatus[] = ["submitted", "processing", "pending", "unknown"];

/** The four states a row shows (colour + icon + word); the detail screen shows the exact one. */
export function rowStatus(status: TransactionStatus): ActivityItem["status"] {
  if (status === "successful") return "successful";
  // Called off before anything was sent: not an error, so it isn't shown in red.
  if (status === "cancelled") return "cancelled";
  if (status === "failed" || status === "reversed") return "failed";
  return "pending";
}

export const isInFlight = (status: TransactionStatus) => IN_FLIGHT.includes(status);

export function toItem(p: PaymentView): ActivityItem {
  const total = p.total_minor ?? p.amount_minor;
  // A cash deposit is money in: the agent sent it to the user's wallet.
  const incoming = p.cash?.kind === "cash_in";
  return {
    id: p.id,
    kind: incoming ? "received" : "sent",
    title: p.bill?.biller_name ?? p.recipient.name ?? p.recipient.phone_masked ?? p.bank?.account_masked ?? "—",
    subtitle: p.source?.name ?? "",
    at: p.created_at,
    amount: pesewas(incoming ? p.amount_minor : -total) as Pesewas,
    status: rowStatus(p.status),
  };
}

abstract class Observable {
  protected state: ActivityState;
  private readonly listeners = new Set<() => void>();
  constructor(initial: ActivityState) {
    this.state = initial;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  protected set(change: Partial<ActivityState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }
}

export class LocalActivityStore extends Observable implements ActivityBackend {
  constructor() {
    super({ loaded: true, source: "demo", items: [...DEMO_ACTIVITY], payments: {}, recovery: null, checking: false, error: null });
  }
  async load() {}
  async checkStatus() {}
  async receipt() {
    return null;
  }
  async open() {}
  private static readonly NONE: ApprovalStep = { ok: false, error: "not_available", message: "Only payments on the server can be approved here." };
  async confirmTransfer() {
    return LocalActivityStore.NONE;
  }
  async submitTransfer() {
    return LocalActivityStore.NONE;
  }
  async cancelTransfer() {
    return LocalActivityStore.NONE;
  }
}

export class ApiActivityStore extends Observable implements ActivityBackend {
  constructor(private readonly client = new ApiClient()) {
    super({ loaded: false, source: "live", items: [], payments: {}, recovery: null, checking: false, error: null });
  }

  private async list() {
    const r = await this.client.call<{ transactions: PaymentView[] }>("GET", "/transactions");
    if (!r.ok) return this.set({ loaded: true, error: r.message });
    const list = r.body.transactions.filter(shown);
    this.set({ loaded: true, error: null, items: list.map(toItem), payments: Object.fromEntries(list.map((p) => [p.id, p])) });
  }

  async load() {
    try {
      await this.loadOnce();
    } catch {
      // No connection: say so rather than leave an uncaught error behind.
      this.set({ checking: false, loaded: true, error: UNREACHABLE });
    }
  }

  private async loadOnce() {
    this.set({ checking: true });
    const r = await this.client.call<{ checked: number; results: Array<{ before: TransactionStatus; after: TransactionStatus; reachable: boolean }> }>(
      "POST",
      "/transactions/check-in-flight",
    );
    // "Finished while the app was closed" adds up over this session, so a later check doesn't hide it.
    const earlier = this.state.recovery;
    const recovery: Recovery | null =
      r.ok && (r.body.checked > 0 || earlier)
        ? {
            checked: (earlier?.checked ?? 0) + r.body.checked,
            finished: (earlier?.finished ?? 0) + r.body.results.filter((x) => x.reachable && !isInFlight(x.after)).length,
            stillWaiting: r.body.results.filter((x) => x.reachable && isInFlight(x.after)).length,
            unreachable: r.body.results.filter((x) => !x.reachable).length,
          }
        : earlier;
    await this.list();
    this.set({ checking: false, recovery });
  }

  async receipt(id: string): Promise<Receipt | null> {
    const r = await this.client.call<Receipt>("GET", `/transactions/${id}/receipt`);
    return r.ok ? r.body : null;
  }

  /** Keep one payment's latest view (and its row, if listed). */
  private keep(p: PaymentView) {
    const listed = this.state.items.some((i) => i.id === p.id);
    this.set({
      error: null,
      payments: { ...this.state.payments, [p.id]: p },
      items: listed ? this.state.items.map((i) => (i.id === p.id ? toItem(p) : i)) : shown(p) ? [toItem(p), ...this.state.items] : this.state.items,
    });
  }

  async open(id: string) {
    const r = await this.client.call<PaymentView>("GET", `/transactions/${encodeURIComponent(id)}`).catch(() => null);
    if (!r) return this.set({ error: UNREACHABLE });
    if (!r.ok) return this.set({ error: r.message });
    this.keep(r.body);
  }

  private async step(run: () => Promise<ApprovalStep>): Promise<ApprovalStep> {
    try {
      const result = await run();
      if (result.payment) this.keep(result.payment);
      return result;
    } catch {
      return { ok: false, error: "unreachable", message: UNREACHABLE };
    }
  }

  confirmTransfer(id: string) {
    return this.step(async () => {
      const p = this.state.payments[id];
      if (!p) return { ok: false, error: "not_found", message: "That payment isn't loaded. Go back and open it again." };
      if (p.status === "awaiting_confirmation") {
        const c = await this.client.call<PaymentView>("POST", `/transactions/${id}/confirm`, { amount_minor: p.amount_minor, fee_minor: p.fee_minor });
        if (!c.ok) return { ok: false, error: c.error, message: c.message, ...(c.body.transaction ? { payment: c.body.transaction as PaymentView } : {}) };
      }
      const a = await this.client.call<PaymentView & { instructions: string | null; simulated_prompt?: boolean }>("POST", `/transactions/${id}/authorise`);
      if (a.ok) return { ok: true, payment: a.body, instructions: a.body.instructions, simulated: a.body.simulated_prompt === true };
      if (a.error === "quote_expired") {
        // Quote it again (same amount); the user confirms the fresh fee before anything is sent.
        const fresh = await this.client.call<PaymentView>("POST", `/transactions/${id}/change`, { amount_minor: p.amount_minor });
        if (fresh.ok) return { ok: false, error: "quote_expired", message: a.message, payment: fresh.body };
      }
      return { ok: false, error: a.error, message: a.message };
    });
  }

  submitTransfer(id: string) {
    return this.step(async () => {
      const r = await this.client.call<PaymentView & { waiting_for_approval?: boolean }>("POST", `/transactions/${id}/submit`);
      if (!r.ok) return { ok: false, error: r.error, message: r.message };
      return { ok: true, payment: r.body, waiting: r.body.waiting_for_approval === true };
    });
  }

  cancelTransfer(id: string) {
    return this.step(async () => {
      const r = await this.client.call<PaymentView>("POST", `/transactions/${id}/cancel`);
      return r.ok ? { ok: true, payment: r.body } : { ok: false, error: r.error, message: r.message };
    });
  }

  async checkStatus(id: string) {
    this.set({ checking: true });
    const r = await this.client.call<PaymentView>("GET", `/transactions/${encodeURIComponent(id)}/status`);
    if (!r.ok) {
      this.set({ checking: false, error: r.message });
      return;
    }
    const payments = { ...this.state.payments, [id]: r.body };
    this.set({ checking: false, error: null, payments, items: this.state.items.map((i) => (i.id === id ? toItem(r.body) : i)) });
  }
}
