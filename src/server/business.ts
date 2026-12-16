/**
 * Business endpoints (BIZ-001, part 1):
 *
 *   GET  /business/profile                 the user's business, or null
 *   PUT  /business/profile                 create it, or change its name and trade
 *   GET  /business/entries?from=&to=       sales and expenses (newest first), cancelled ones included
 *   POST /business/entries                 record a sale or expense (Idempotency-Key required)
 *   POST /business/entries/:id/void        cancel a wrong record, with a reason
 *   GET  /business/summary?period=today|week|month   (or from=&to=) money in, money out, and what may be missing
 *
 * Part 2, customers and invoices:
 *   GET  /business/customers               POST /business/customers
 *   GET  /business/invoices                each with its items, payments, what is still owed and whether it is overdue
 *   POST /business/invoices                (Idempotency-Key) numbered INV-0001, INV-0002…
 *   POST /business/invoices/:id/payments   (Idempotency-Key) a payment received; recorded as a sale with a receipt number
 *   POST /business/invoices/:id/cancel     only an invoice with no payments
 *   GET  /business/receipts/:entryId       the receipt for a payment on an invoice
 *
 * These are the owner's own records. Nothing here moves money or talks to a provider.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import {
  checkProfile,
  ENTRY_KINDS,
  PAYMENT_METHODS,
  periodRange,
  PERIODS,
  recordEntry,
  summarizeBusiness,
  voidEntry,
  type BusinessEntry,
  type BusinessProfile,
  type BusinessResult,
  type BusinessSummary,
  type DayRange,
} from "../business.js";
import {
  cancelInvoice,
  checkCustomer,
  createInvoice,
  INVOICE_CATEGORIES,
  invoiceLabel,
  invoiceState,
  MAX_LINES,
  receiptLabel,
  recordInvoicePayment,
  type Customer,
  type Invoice,
  type InvoiceResult,
} from "../business-invoices.js";
import { pesewas } from "../money.js";
import { formatPhone, normalizeGhanaPhone } from "../phone.js";
import { BusinessRepository, type Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type ApiRequest, type ApiResponse, type Authenticate, type Handler } from "./http.js";

export type BusinessDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

const ProfileBody = z.strictObject({ name: z.string().max(200), trade: z.string().max(200).nullable() });
const EntryBody = z.strictObject({
  kind: z.enum(ENTRY_KINDS),
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  category: z.string().max(30),
  method: z.enum(PAYMENT_METHODS),
  note: z.string().max(500).nullable(),
  occurred_on: z.string().max(20),
});
const VoidBody = z.strictObject({ reason: z.string().max(500) });
const CustomerBody = z.strictObject({ name: z.string().max(200), phone: z.string().max(30).nullable() });
const InvoiceBody = z.strictObject({
  customer_id: z.string().min(1).max(100),
  category: z.enum(INVOICE_CATEGORIES),
  lines: z
    .array(z.strictObject({ description: z.string().max(200), quantity: z.number().int(), unit_price_minor: z.number().int().max(Number.MAX_SAFE_INTEGER) }))
    .max(MAX_LINES + 1),
  issued_on: z.string().max(20),
  due_on: z.string().max(20),
  payment_note: z.string().max(500).nullable(),
});
const PaymentBody = z.strictObject({
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  method: z.enum(PAYMENT_METHODS),
  occurred_on: z.string().max(20),
});
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const profileView = (p: BusinessProfile) => ({ id: p.id, name: p.name, trade: p.trade, created_at: p.createdAt });
export const entryView = (e: BusinessEntry) => ({
  id: e.id,
  kind: e.kind,
  amount_minor: e.amount,
  category: e.category,
  method: e.method,
  note: e.note,
  occurred_on: e.occurredOn,
  created_at: e.createdAt,
  voided_at: e.voidedAt,
  void_reason: e.voidReason,
  invoice_id: e.invoiceId,
  receipt_number: e.receiptNumber,
});
export const customerView = (c: Customer) => {
  const phone = c.phoneE164 ? normalizeGhanaPhone(c.phoneE164) : null;
  // The owner's own contact for this customer, so they can send the payment request themselves.
  return { id: c.id, name: c.name, phone: phone?.ok ? formatPhone(phone.phone) : null, created_at: c.createdAt };
};
export const invoiceView = (i: Invoice, entries: BusinessEntry[], now: Date) => {
  const st = invoiceState(i, entries, now);
  return {
    id: i.id,
    number: i.number,
    label: invoiceLabel(i.number),
    customer_id: i.customerId,
    category: i.category,
    lines: i.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price_minor: l.unitPrice })),
    total_minor: i.total,
    issued_on: i.issuedOn,
    due_on: i.dueOn,
    payment_note: i.paymentNote,
    created_at: i.createdAt,
    cancelled_at: i.cancelledAt,
    cancel_reason: i.cancelReason,
    status: st.status,
    overdue: st.overdue,
    paid_minor: st.paid,
    outstanding_minor: st.outstanding,
    payments: st.payments.map((p) => ({ entry_id: p.id, receipt_number: p.receiptNumber, amount_minor: p.amount, method: p.method, occurred_on: p.occurredOn })),
  };
};
export const summaryView = (s: BusinessSummary) => ({
  from: s.range.from,
  to: s.range.to,
  sales_minor: s.sales,
  expenses_minor: s.expenses,
  // Named for what it is: money in minus money out from the records. Not profit.
  recorded_net_minor: s.net,
  sales_count: s.salesCount,
  expenses_count: s.expensesCount,
  sales_by_category: s.salesByCategory.map((c) => ({ category: c.category, amount_minor: c.amount })),
  expenses_by_category: s.expensesByCategory.map((c) => ({ category: c.category, amount_minor: c.amount })),
  by_method: Object.fromEntries(Object.entries(s.byMethod).map(([m, v]) => [m, { in_minor: v.in, out_minor: v.out }])),
  days_counted: s.daysCounted,
  gaps: s.gaps,
});

export function createBusinessApi(deps: BusinessDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const repo = new BusinessRepository(deps.db);
  const signed = signedIn(deps.authenticate);

  /** Business routes need a business profile first. */
  const asBusiness = (handle: (request: ApiRequest, params: Record<string, string>, businessId: string) => Promise<ApiResponse>) =>
    signed(async (request, params, userId) => {
      const profile = repo.profileForUser(userId);
      return profile ? handle(request, params, profile.id) : problem(404, "no_business", "Set up your business first.");
    });

  const CONFLICTS = new Set(["already_voided", "duplicate_entry", "invoice_cancelled", "already_paid", "has_payments", "overpayment"]);
  const fromCore = (r: Extract<BusinessResult<unknown> | InvoiceResult<unknown>, { ok: false }>): ApiResponse =>
    problem(r.error === "not_found" ? 404 : CONFLICTS.has(r.error) ? 409 : 400, r.error, r.message);
  const keyOf = (request: ApiRequest) => {
    const key = request.headers["idempotency-key"];
    return key && key.length >= 8 && key.length <= 100 ? key : null;
  };
  const NEED_KEY = () => problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters).");
  const idFor = (prefix: string, businessId: string, key: string) => `${prefix}_${createHash("sha256").update(`${prefix}|${businessId}|${key}`).digest("hex").slice(0, 24)}`;

  /** ?period=… or ?from=…&to=…; null if neither is valid. */
  const rangeOf = (query: Record<string, string | undefined>): DayRange | null => {
    if (query.from !== undefined || query.to !== undefined) {
      const { from, to } = query;
      return from && to && DAY.test(from) && DAY.test(to) && from <= to ? { from, to } : null;
    }
    const period = PERIODS.find((p) => p === (query.period ?? "today"));
    return period ? periodRange(period, now()) : null;
  };

  const router = new Router();

  router.add(
    "GET",
    "/business/profile",
    signed(async (_r, _p, userId) => {
      const profile = repo.profileForUser(userId);
      return json(200, { profile: profile ? profileView(profile) : null });
    }),
  );

  router.add(
    "PUT",
    "/business/profile",
    signed(async (request, _p, userId) => {
      const body = ProfileBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const checked = checkProfile(body.data);
      if (!checked.ok) return fromCore(checked);
      const existed = repo.profileForUser(userId) !== null;
      const id = `biz_${createHash("sha256").update(userId).digest("hex").slice(0, 20)}`;
      const profile = repo.saveProfile(userId, id, checked.value, now());
      return json(existed ? 200 : 201, { profile: profileView(profile) });
    }),
  );

  router.add(
    "GET",
    "/business/entries",
    asBusiness(async (request, _p, businessId) => {
      const filtered = request.query.from !== undefined || request.query.to !== undefined;
      const range = filtered ? rangeOf(request.query) : undefined;
      if (range === null) return problem(400, "invalid_request", "Give from and to as YYYY-MM-DD, from first.");
      return json(200, { entries: repo.entries(businessId, range).map(entryView) });
    }),
  );

  router.add(
    "POST",
    "/business/entries",
    asBusiness(async (request, _p, businessId) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters).");
      const body = EntryBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      // The same key always gives the same record ID, so a retry can't record a sale twice.
      const id = `bze_${createHash("sha256").update(`${businessId}|${key}`).digest("hex").slice(0, 24)}`;
      const b = body.data;
      const existing = repo.entry(businessId, id);
      if (existing) {
        const same = existing.kind === b.kind && existing.amount === b.amount_minor && existing.category === b.category && existing.method === b.method && existing.occurredOn === b.occurred_on;
        return same ? json(200, { ...entryView(existing), replayed: true }) : problem(409, "idempotency_conflict", "This request key was already used for a different record.");
      }
      const result = recordEntry([], { id, kind: b.kind, amount: pesewas(b.amount_minor), category: b.category, method: b.method, note: b.note, occurredOn: b.occurred_on, now: now() });
      if (!result.ok) return fromCore(result);
      repo.add(businessId, result.value);
      return json(201, entryView(result.value));
    }),
  );

  router.add(
    "POST",
    "/business/entries/:id/void",
    asBusiness(async (request, { id }, businessId) => {
      const body = VoidBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = voidEntry(repo.entry(businessId, id ?? ""), body.data.reason, now());
      if (!result.ok) return fromCore(result);
      repo.saveVoid(businessId, result.value);
      return json(200, entryView(result.value));
    }),
  );

  router.add(
    "GET",
    "/business/summary",
    asBusiness(async (request, _p, businessId) => {
      const range = rangeOf(request.query);
      if (!range) return problem(400, "invalid_request", "Use period=today, week or month, or from and to as YYYY-MM-DD.");
      return json(200, summaryView(summarizeBusiness(repo.entries(businessId, range), range, now())));
    }),
  );

  router.add(
    "GET",
    "/business/customers",
    asBusiness(async (_r, _p, businessId) => json(200, { customers: repo.customers(businessId).map(customerView) })),
  );

  router.add(
    "POST",
    "/business/customers",
    asBusiness(async (request, _p, businessId) => {
      const body = CustomerBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const checked = checkCustomer(body.data);
      if (!checked.ok) return fromCore(checked);
      const same = repo.customers(businessId).find((c) => c.name.toLowerCase() === checked.value.name.toLowerCase());
      if (same) return problem(409, "duplicate_customer", "You already have a customer with this name.", { customer: customerView(same) });
      const customer: Customer = { id: `cus_${createHash("sha256").update(`${businessId}|${checked.value.name.toLowerCase()}`).digest("hex").slice(0, 20)}`, ...checked.value, createdAt: now().toISOString() };
      repo.addCustomer(businessId, customer);
      return json(201, customerView(customer));
    }),
  );

  router.add(
    "GET",
    "/business/invoices",
    asBusiness(async (_r, _p, businessId) => {
      const entries = repo.entries(businessId);
      return json(200, { invoices: repo.invoices(businessId).map((i) => invoiceView(i, entries, now())) });
    }),
  );

  router.add(
    "POST",
    "/business/invoices",
    asBusiness(async (request, _p, businessId) => {
      const key = keyOf(request);
      if (!key) return NEED_KEY();
      const body = InvoiceBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const b = body.data;
      const id = idFor("inv", businessId, key);
      const existing = repo.invoice(businessId, id);
      if (existing) {
        const same = existing.customerId === b.customer_id && existing.lines.length === b.lines.length && existing.issuedOn === b.issued_on && existing.dueOn === b.due_on;
        return same ? json(200, { ...invoiceView(existing, repo.entries(businessId), now()), replayed: true }) : problem(409, "idempotency_conflict", "This request key was already used for a different invoice.");
      }
      if (!repo.customer(businessId, b.customer_id)) return problem(404, "not_found", "That customer wasn't found.");
      for (const l of b.lines) if (l.unit_price_minor <= 0) return problem(400, "invalid_line", "Each price must be above zero.");
      const result = createInvoice({
        id,
        number: repo.nextInvoiceNumber(businessId),
        customerId: b.customer_id,
        category: b.category,
        lines: b.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: pesewas(l.unit_price_minor) })),
        issuedOn: b.issued_on,
        dueOn: b.due_on,
        paymentNote: b.payment_note,
        now: now(),
      });
      if (!result.ok) return fromCore(result);
      repo.addInvoice(businessId, result.value);
      return json(201, invoiceView(result.value, [], now()));
    }),
  );

  router.add(
    "POST",
    "/business/invoices/:id/payments",
    asBusiness(async (request, { id }, businessId) => {
      const key = keyOf(request);
      if (!key) return NEED_KEY();
      const body = PaymentBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const entryId = idFor("pay", businessId, key);
      const existing = repo.entry(businessId, entryId);
      if (existing) {
        const same = existing.invoiceId === id && existing.amount === body.data.amount_minor && existing.occurredOn === body.data.occurred_on;
        return same ? json(200, { ...entryView(existing), replayed: true }) : problem(409, "idempotency_conflict", "This request key was already used for a different payment.");
      }
      const entries = repo.entries(businessId);
      const result = recordInvoicePayment(repo.invoice(businessId, id ?? ""), entries, {
        id: entryId,
        receiptNumber: repo.nextReceiptNumber(businessId),
        amount: pesewas(body.data.amount_minor),
        method: body.data.method,
        occurredOn: body.data.occurred_on,
        now: now(),
      });
      if (!result.ok) return fromCore(result);
      repo.add(businessId, result.value);
      return json(201, entryView(result.value));
    }),
  );

  router.add(
    "POST",
    "/business/invoices/:id/cancel",
    asBusiness(async (request, { id }, businessId) => {
      const body = VoidBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const entries = repo.entries(businessId);
      const result = cancelInvoice(repo.invoice(businessId, id ?? ""), entries, body.data.reason, now());
      if (!result.ok) return fromCore(result);
      repo.saveInvoiceCancel(businessId, result.value);
      return json(200, invoiceView(result.value, entries, now()));
    }),
  );

  router.add(
    "GET",
    "/business/receipts/:id",
    signed(async (_r, { id }, userId) => {
      const profile = repo.profileForUser(userId);
      if (!profile) return problem(404, "no_business", "Set up your business first.");
      const entry = repo.entry(profile.id, id ?? "");
      const invoice = entry?.invoiceId ? repo.invoice(profile.id, entry.invoiceId) : undefined;
      if (!entry || !invoice || entry.receiptNumber === null) return problem(404, "not_found", "There's no receipt for that.");
      const customer = repo.customer(profile.id, invoice.customerId);
      return json(200, {
        receipt_number: entry.receiptNumber,
        label: receiptLabel(entry.receiptNumber),
        business: { name: profile.name, trade: profile.trade },
        customer_name: customer?.name ?? null,
        invoice_label: invoiceLabel(invoice.number),
        invoice_total_minor: invoice.total,
        amount_minor: entry.amount,
        method: entry.method,
        paid_on: entry.occurredOn,
        recorded_at: entry.createdAt,
        cancelled_at: entry.voidedAt,
        cancel_reason: entry.voidReason,
      });
    }),
  );

  return router.handler();
}
