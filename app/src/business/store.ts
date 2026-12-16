/**
 * Business mode records (BIZ-001). The screens talk to a BusinessBackend:
 *  - LocalBusiness keeps DEMO records in this browser tab.
 *  - ApiBusiness keeps them on the dev server (/business/*).
 * Checks come from the tested core (src/business.ts) either way, and the
 * summary is worked out from the records with the same core function.
 */

import {
  checkProfile,
  dayOf,
  recordEntry,
  voidEntry,
  type BusinessEntry,
  type BusinessProfile,
  type EntryCategory,
  type EntryKind,
  type PaymentMethod,
} from "../../../src/business.js";
import { DEMO_BUSINESS, demoBusinessEntries } from "../../../src/business-demo.js";
import { pesewas, type Pesewas } from "../../../src/money.js";
import { ApiClient, type ApiAnswer, type Fetch } from "../api/client";

export type BusinessState = {
  /** Null until the owner sets up their business. */
  profile: BusinessProfile | null;
  /** Newest first, cancelled ones included. */
  entries: BusinessEntry[];
  loaded: boolean;
  error: string | null;
};

export type NewEntry = {
  kind: EntryKind;
  amount: Pesewas;
  category: EntryCategory;
  method: PaymentMethod;
  note: string | null;
  occurredOn: string;
};

export interface BusinessBackend {
  readonly mode: "local" | "api";
  getState: () => BusinessState;
  subscribe: (listener: () => void) => () => void;
  load(): Promise<boolean>;
  saveProfile(name: string, trade: string | null): Promise<boolean>;
  /** Record a sale or expense. Never moves money. */
  record(entry: NewEntry): Promise<boolean>;
  /** Cancel a wrong record; it stays in the history with the reason. */
  cancel(id: string, reason: string): Promise<boolean>;
  clearError(): void;
}

const newestFirst = (entries: BusinessEntry[]) =>
  entries.slice().sort((a, b) => (a.occurredOn === b.occurredOn ? b.createdAt.localeCompare(a.createdAt) : b.occurredOn.localeCompare(a.occurredOn)));

abstract class Observable {
  protected state: BusinessState = { profile: null, entries: [], loaded: false, error: null };
  private readonly listeners = new Set<() => void>();
  getState = (): BusinessState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  protected set(patch: Partial<BusinessState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  clearError(): void {
    this.set({ error: null });
  }
}

/** In this browser tab only. Starts with a DEMO shop and two weeks of records. */
export class LocalBusiness extends Observable implements BusinessBackend {
  readonly mode = "local" as const;
  private counter = 0;

  constructor(private readonly now: () => Date = () => new Date(), options: { demo?: boolean } = {}) {
    super();
    if (options.demo ?? true) {
      const at = this.now();
      this.state = {
        profile: { id: "DEMO-BUSINESS", ...DEMO_BUSINESS, createdAt: at.toISOString() },
        entries: newestFirst(demoBusinessEntries(at)),
        loaded: true,
        error: null,
      };
    } else this.state = { ...this.state, loaded: true };
  }

  async load(): Promise<boolean> {
    return true;
  }

  async saveProfile(name: string, trade: string | null): Promise<boolean> {
    const checked = checkProfile({ name, trade });
    if (!checked.ok) return (this.set({ error: checked.message }), false);
    const existing = this.state.profile;
    this.set({ profile: { id: existing?.id ?? "LOCAL-BUSINESS", createdAt: existing?.createdAt ?? this.now().toISOString(), ...checked.value }, error: null });
    return true;
  }

  async record(entry: NewEntry): Promise<boolean> {
    const r = recordEntry(this.state.entries, { ...entry, id: `LOCAL-BIZ-${String(++this.counter).padStart(4, "0")}`, now: this.now() });
    if (!r.ok) return (this.set({ error: r.message }), false);
    this.set({ entries: newestFirst([r.value, ...this.state.entries]), error: null });
    return true;
  }

  async cancel(id: string, reason: string): Promise<boolean> {
    const r = voidEntry(this.state.entries.find((e) => e.id === id), reason, this.now());
    if (!r.ok) return (this.set({ error: r.message }), false);
    this.set({ entries: this.state.entries.map((e) => (e.id === id ? r.value : e)), error: null });
    return true;
  }
}

type ProfileView = { id: string; name: string; trade: string | null; created_at: string };
type EntryView = {
  id: string;
  kind: EntryKind;
  amount_minor: number;
  category: EntryCategory;
  method: PaymentMethod;
  note: string | null;
  occurred_on: string;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
};

const toEntry = (v: EntryView): BusinessEntry => ({
  id: v.id,
  kind: v.kind,
  amount: pesewas(v.amount_minor),
  category: v.category,
  method: v.method,
  note: v.note,
  occurredOn: v.occurred_on,
  createdAt: v.created_at,
  voidedAt: v.voided_at,
  voidReason: v.void_reason,
});

/** Records kept on the dev API server. */
export class ApiBusiness extends Observable implements BusinessBackend {
  readonly mode = "api" as const;
  private readonly client: ApiClient;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetchFn?: Fetch } = {}) {
    super();
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetchFn);
  }

  async load(): Promise<boolean> {
    return this.guard(async () => {
      const p = await this.client.call<{ profile: ProfileView | null }>("GET", "/business/profile");
      if (!p.ok) return this.fail(p);
      if (!p.body.profile) return (this.set({ profile: null, entries: [], loaded: true, error: null }), true);
      const profile = { id: p.body.profile.id, name: p.body.profile.name, trade: p.body.profile.trade, createdAt: p.body.profile.created_at };
      const e = await this.client.call<{ entries: EntryView[] }>("GET", "/business/entries");
      if (!e.ok) return this.fail(e);
      this.set({ profile, entries: newestFirst(e.body.entries.map(toEntry)), loaded: true, error: null });
      return true;
    });
  }

  async saveProfile(name: string, trade: string | null): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call("PUT", "/business/profile", { name, trade });
      return r.ok ? this.load() : this.fail(r);
    });
  }

  async record(entry: NewEntry): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call<EntryView>(
        "POST",
        "/business/entries",
        { kind: entry.kind, amount_minor: entry.amount, category: entry.category, method: entry.method, note: entry.note, occurred_on: entry.occurredOn },
        // Lets the server spot a repeated request, so a sale is never recorded twice.
        { "Idempotency-Key": crypto.randomUUID() },
      );
      if (!r.ok) return this.fail(r);
      this.set({ entries: newestFirst([toEntry(r.body), ...this.state.entries]), error: null });
      return true;
    });
  }

  async cancel(id: string, reason: string): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call<EntryView>("POST", `/business/entries/${encodeURIComponent(id)}/void`, { reason });
      if (!r.ok) return this.fail(r);
      this.set({ entries: this.state.entries.map((e) => (e.id === id ? toEntry(r.body) : e)), error: null });
      return true;
    });
  }

  private async guard(run: () => Promise<boolean>): Promise<boolean> {
    try {
      return await run();
    } catch {
      this.set({ error: "The dev API server can't be reached. Start it with npm run dev:full." });
      return false;
    }
  }

  private fail(r: Extract<ApiAnswer<unknown>, { ok: false }>): false {
    this.set({ error: r.message, loaded: true });
    return false;
  }
}

/** Today in Ghana, for the date field's default and limit. */
export const todayInGhana = (now = new Date()) => dayOf(now);
