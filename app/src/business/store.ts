/**
 * Business mode records (BIZ-001). The screens talk to a BusinessBackend:
 *  - LocalBusiness keeps DEMO records in this browser tab.
 *  - ApiBusiness keeps them on the dev server (/business/*).
 * Checks come from the tested core (src/business.ts) either way, and the
 * summary is worked out from the records with the same core function.
 *
 * Staff (src/business-staff.ts): on the dev server a staff member signs in
 * with their own number and gets only what their role allows; the server
 * decides. In this tab the owner can keep the staff list, but nobody else can
 * sign in to it, since it lives only in this browser.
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
import { DEMO_BUSINESS, demoBusiness } from "../../../src/business-demo.js";
import { addStaff as addStaffCore, removeStaff as removeStaffCore, type BusinessRole, type StaffMember, type StaffRole } from "../../../src/business-staff.js";
import {
  cancelInvoice as cancelInvoiceCore,
  checkCustomer,
  createInvoice as createInvoiceCore,
  recordInvoicePayment,
  type Customer,
  type Invoice,
  type InvoiceCategory,
  type InvoiceLine,
} from "../../../src/business-invoices.js";
import { normalizeGhanaPhone } from "../../../src/phone.js";
import { pesewas, type Pesewas } from "../../../src/money.js";
import { ApiClient, type ApiAnswer, type Fetch } from "../api/client";

export type BusinessState = {
  /** Null until the owner sets up their business. */
  profile: BusinessProfile | null;
  /** Newest first, cancelled ones included. */
  entries: BusinessEntry[];
  customers: Customer[];
  /** Newest first. */
  invoices: Invoice[];
  /** What the signed-in person may do here. */
  role: BusinessRole;
  /** Set when signed in as staff: who they are. */
  self: { id: string; name: string; role: StaffRole } | null;
  /** The owner's staff, current and removed. Empty for staff. */
  staff: StaffMember[];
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

export type NewInvoice = { customerId: string; category: InvoiceCategory; lines: InvoiceLine[]; issuedOn: string; dueOn: string; paymentNote: string | null };
export type NewPayment = { amount: Pesewas; method: PaymentMethod; occurredOn: string };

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
  /** The new customer, or the existing one with the same name. Null if refused. */
  addCustomer(name: string, phone: string | null): Promise<Customer | null>;
  createInvoice(invoice: NewInvoice): Promise<Invoice | null>;
  /** A payment received on an invoice: recorded as a sale, with a receipt number. */
  recordPayment(invoiceId: string, payment: NewPayment): Promise<BusinessEntry | null>;
  cancelInvoice(invoiceId: string, reason: string): Promise<boolean>;
  /** Owner only: add someone by phone number with a role. */
  addStaff(name: string, phone: string, role: StaffRole): Promise<boolean>;
  /** Owner only: they lose access at once; their records stay. */
  removeStaff(id: string): Promise<boolean>;
  clearError(): void;
}

const newestFirst = (entries: BusinessEntry[]) =>
  entries.slice().sort((a, b) => (a.occurredOn === b.occurredOn ? b.createdAt.localeCompare(a.createdAt) : b.occurredOn.localeCompare(a.occurredOn)));

abstract class Observable {
  protected state: BusinessState = { profile: null, entries: [], customers: [], invoices: [], role: "owner", self: null, staff: [], loaded: false, error: null };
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
      const demo = demoBusiness(at);
      this.state = {
        profile: { id: "DEMO-BUSINESS", ...DEMO_BUSINESS, createdAt: at.toISOString() },
        entries: newestFirst(demo.entries),
        customers: demo.customers,
        invoices: demo.invoices,
        role: "owner",
        self: null,
        staff: demo.staff,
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

  async addCustomer(name: string, phone: string | null): Promise<Customer | null> {
    const checked = checkCustomer({ name, phone });
    if (!checked.ok) return (this.set({ error: checked.message }), null);
    const same = this.state.customers.find((c) => c.name.toLowerCase() === checked.value.name.toLowerCase());
    if (same) return same;
    const customer: Customer = { id: `LOCAL-CUS-${++this.counter}`, ...checked.value, createdAt: this.now().toISOString() };
    this.set({ customers: [...this.state.customers, customer].sort((a, b) => a.name.localeCompare(b.name)), error: null });
    return customer;
  }

  async createInvoice(invoice: NewInvoice): Promise<Invoice | null> {
    const number = Math.max(0, ...this.state.invoices.map((i) => i.number)) + 1;
    const r = createInvoiceCore({ ...invoice, id: `LOCAL-INV-${++this.counter}`, number, now: this.now() });
    if (!r.ok) return (this.set({ error: r.message }), null);
    this.set({ invoices: [r.value, ...this.state.invoices], error: null });
    return r.value;
  }

  async recordPayment(invoiceId: string, payment: NewPayment): Promise<BusinessEntry | null> {
    const receiptNumber = Math.max(0, ...this.state.entries.map((e) => e.receiptNumber ?? 0)) + 1;
    const r = recordInvoicePayment(this.state.invoices.find((i) => i.id === invoiceId), this.state.entries, {
      ...payment,
      id: `LOCAL-PAY-${++this.counter}`,
      receiptNumber,
      now: this.now(),
    });
    if (!r.ok) return (this.set({ error: r.message }), null);
    this.set({ entries: newestFirst([r.value, ...this.state.entries]), error: null });
    return r.value;
  }

  async cancelInvoice(invoiceId: string, reason: string): Promise<boolean> {
    const r = cancelInvoiceCore(this.state.invoices.find((i) => i.id === invoiceId), this.state.entries, reason, this.now());
    if (!r.ok) return (this.set({ error: r.message }), false);
    this.set({ invoices: this.state.invoices.map((i) => (i.id === invoiceId ? r.value : i)), error: null });
    return true;
  }

  async addStaff(name: string, phone: string, role: StaffRole): Promise<boolean> {
    const r = addStaffCore(this.state.staff, { id: `LOCAL-STAFF-${++this.counter}`, name, phone, role, now: this.now(), ownerPhoneE164: null });
    if (!r.ok) return (this.set({ error: r.message }), false);
    this.set({ staff: [...this.state.staff, r.value], error: null });
    return true;
  }

  async removeStaff(id: string): Promise<boolean> {
    const r = removeStaffCore(this.state.staff.find((m) => m.id === id), this.now());
    if (!r.ok) return (this.set({ error: r.message }), false);
    this.set({ staff: this.state.staff.map((m) => (m.id === id ? r.value : m)), error: null });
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
  invoice_id: string | null;
  receipt_number: number | null;
  recorded_by?: string | null;
};
type MemberView = { id: string; name: string; phone: string; role: StaffRole; added_at: string; removed_at: string | null };
const toMember = (v: MemberView): StaffMember => {
  const phone = normalizeGhanaPhone(v.phone);
  return { id: v.id, name: v.name, phoneE164: phone.ok ? phone.phone.e164 : v.phone, role: v.role, addedAt: v.added_at, removedAt: v.removed_at };
};
type CustomerView = { id: string; name: string; phone: string | null; created_at: string };
type InvoiceView = {
  id: string;
  number: number;
  customer_id: string;
  category: InvoiceCategory;
  lines: Array<{ description: string; quantity: number; unit_price_minor: number }>;
  total_minor: number;
  issued_on: string;
  due_on: string;
  payment_note: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};
const toCustomer = (v: CustomerView): Customer => {
  const phone = v.phone ? normalizeGhanaPhone(v.phone) : null;
  return { id: v.id, name: v.name, phoneE164: phone?.ok ? phone.phone.e164 : null, createdAt: v.created_at };
};
const toInvoice = (v: InvoiceView): Invoice => ({
  id: v.id,
  number: v.number,
  customerId: v.customer_id,
  category: v.category,
  lines: v.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: pesewas(l.unit_price_minor) })),
  total: pesewas(v.total_minor),
  issuedOn: v.issued_on,
  dueOn: v.due_on,
  paymentNote: v.payment_note,
  createdAt: v.created_at,
  cancelledAt: v.cancelled_at,
  cancelReason: v.cancel_reason,
});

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
  invoiceId: v.invoice_id,
  receiptNumber: v.receipt_number,
  recordedBy: v.recorded_by ?? null,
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
      const p = await this.client.call<{ profile: ProfileView | null; role: BusinessRole | null; staff: { id: string; name: string; role: StaffRole } | null }>("GET", "/business/profile");
      if (!p.ok) return this.fail(p);
      const empty = { entries: [], customers: [], invoices: [], staff: [] };
      if (!p.body.profile) return (this.set({ profile: null, ...empty, role: "owner", self: null, loaded: true, error: null }), true);
      const profile = { id: p.body.profile.id, name: p.body.profile.name, trade: p.body.profile.trade, createdAt: p.body.profile.created_at };
      if (p.body.role !== "owner" && p.body.staff) {
        // Staff: only the records they made. The server refuses everything else anyway.
        const e = await this.client.call<{ entries: EntryView[] }>("GET", "/business/entries");
        if (!e.ok) return this.fail(e);
        this.set({ profile, ...empty, entries: newestFirst(e.body.entries.map(toEntry)), role: p.body.staff.role, self: p.body.staff, loaded: true, error: null });
        return true;
      }
      const [e, c, i, m] = await Promise.all([
        this.client.call<{ entries: EntryView[] }>("GET", "/business/entries"),
        this.client.call<{ customers: CustomerView[] }>("GET", "/business/customers"),
        this.client.call<{ invoices: InvoiceView[] }>("GET", "/business/invoices"),
        this.client.call<{ members: MemberView[] }>("GET", "/business/members"),
      ]);
      if (!e.ok) return this.fail(e);
      if (!c.ok) return this.fail(c);
      if (!i.ok) return this.fail(i);
      if (!m.ok) return this.fail(m);
      this.set({
        profile,
        entries: newestFirst(e.body.entries.map(toEntry)),
        customers: c.body.customers.map(toCustomer),
        invoices: i.body.invoices.map(toInvoice),
        staff: m.body.members.map(toMember),
        role: "owner",
        self: null,
        loaded: true,
        error: null,
      });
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

  async addCustomer(name: string, phone: string | null): Promise<Customer | null> {
    return this.guard(async () => {
      const r = await this.client.call<CustomerView>("POST", "/business/customers", { name, phone: phone?.trim() || null });
      // Same name as an existing customer: use that one.
      if (!r.ok && r.error === "duplicate_customer") return toCustomer(r.body.customer as CustomerView);
      if (!r.ok) return this.fail(r, null);
      const customer = toCustomer(r.body);
      this.set({ customers: [...this.state.customers, customer].sort((a, b) => a.name.localeCompare(b.name)), error: null });
      return customer;
    }, null);
  }

  async createInvoice(invoice: NewInvoice): Promise<Invoice | null> {
    return this.guard(async () => {
      const r = await this.client.call<InvoiceView>(
        "POST",
        "/business/invoices",
        {
          customer_id: invoice.customerId,
          category: invoice.category,
          lines: invoice.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price_minor: l.unitPrice })),
          issued_on: invoice.issuedOn,
          due_on: invoice.dueOn,
          payment_note: invoice.paymentNote,
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      if (!r.ok) return this.fail(r, null);
      const made = toInvoice(r.body);
      this.set({ invoices: [made, ...this.state.invoices], error: null });
      return made;
    }, null);
  }

  async recordPayment(invoiceId: string, payment: NewPayment): Promise<BusinessEntry | null> {
    return this.guard(async () => {
      const r = await this.client.call<EntryView>(
        "POST",
        `/business/invoices/${encodeURIComponent(invoiceId)}/payments`,
        { amount_minor: payment.amount, method: payment.method, occurred_on: payment.occurredOn },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      if (!r.ok) return this.fail(r, null);
      const entry = toEntry(r.body);
      this.set({ entries: newestFirst([entry, ...this.state.entries]), error: null });
      return entry;
    }, null);
  }

  async cancelInvoice(invoiceId: string, reason: string): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call<InvoiceView>("POST", `/business/invoices/${encodeURIComponent(invoiceId)}/cancel`, { reason });
      if (!r.ok) return this.fail(r);
      this.set({ invoices: this.state.invoices.map((i) => (i.id === invoiceId ? toInvoice(r.body) : i)), error: null });
      return true;
    });
  }

  async addStaff(name: string, phone: string, role: StaffRole): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call<MemberView>("POST", "/business/members", { name, phone, role });
      if (!r.ok) return this.fail(r);
      this.set({ staff: [...this.state.staff, toMember(r.body)], error: null });
      return true;
    });
  }

  async removeStaff(id: string): Promise<boolean> {
    return this.guard(async () => {
      const r = await this.client.call<MemberView>("POST", `/business/members/${encodeURIComponent(id)}/remove`, {});
      if (!r.ok) return this.fail(r);
      this.set({ staff: this.state.staff.map((m) => (m.id === id ? toMember(r.body) : m)), error: null });
      return true;
    });
  }

  private async guard<T>(run: () => Promise<T>, onError: T = false as T): Promise<T> {
    try {
      return await run();
    } catch {
      this.set({ error: "The dev API server can't be reached. Start it with npm run dev:full." });
      return onError;
    }
  }

  private fail(r: Extract<ApiAnswer<unknown>, { ok: false }>): false;
  private fail<T>(r: Extract<ApiAnswer<unknown>, { ok: false }>, value: T): T;
  private fail(r: Extract<ApiAnswer<unknown>, { ok: false }>, value: unknown = false): unknown {
    this.set({ error: r.message, loaded: true });
    return value;
  }
}

/** Today in Ghana, for the date field's default and limit. */
export const todayInGhana = (now = new Date()) => dayOf(now);
