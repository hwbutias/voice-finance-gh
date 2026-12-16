/**
 * Business mode part 2 (BIZ-001): customers, invoices, payments on invoices,
 * outstanding balances and receipts.
 *
 * Rules:
 *  - An invoice is a request for money, not income. Money counts as a sale only
 *    when the owner records a payment on the invoice; each payment is a sale
 *    record (src/business.ts) linked to the invoice, with its own receipt number.
 *  - A payment can't be more than what is still owed, or dated before the invoice.
 *  - Invoices are never edited or deleted. One with no payments can be
 *    cancelled with a reason. A wrong payment is cancelled like any record, and
 *    the invoice is owed again.
 *  - Invoice and receipt numbers run in order per business and are never reused.
 *  - Nothing here moves money or contacts the customer: a payment request is a
 *    message the owner shares themselves. "How to pay" is the owner's own text.
 *
 * Pure functions: records in, result out.
 */

import { dayOf, recordEntry, type BusinessEntry, type BusinessError, type PaymentMethod } from "./business.js";
import { add, subtract, ZERO, type Pesewas } from "./money.js";
import { normalizeGhanaPhone } from "./phone.js";

export const INVOICE_CATEGORIES = ["goods", "services"] as const;
export type InvoiceCategory = (typeof INVOICE_CATEGORIES)[number];

export const CUSTOMER_NAME_MIN = 2;
export const CUSTOMER_NAME_MAX = 60;
export const MAX_LINES = 20;
export const LINE_TEXT_MAX = 80;
export const MAX_QUANTITY = 9_999;
export const PAYMENT_NOTE_MAX = 120;
export const MAX_DUE_DAYS = 365;

export type Customer = { id: string; name: string; phoneE164: string | null; createdAt: string };

export type InvoiceLine = { description: string; quantity: number; unitPrice: Pesewas };

export type Invoice = {
  id: string;
  /** 1, 2, 3… per business; shown as INV-0001. */
  number: number;
  customerId: string;
  category: InvoiceCategory;
  lines: InvoiceLine[];
  total: Pesewas;
  issuedOn: string;
  dueOn: string;
  /** The owner's own words on how to pay, e.g. their MoMo number. */
  paymentNote: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
};

export type InvoiceError =
  | "invalid_customer"
  | "invalid_phone"
  | "no_lines"
  | "too_many_lines"
  | "invalid_line"
  | "invalid_date"
  | "future_date"
  | "due_before_issue"
  | "due_too_far"
  | "invalid_note"
  | "invoice_cancelled"
  | "already_paid"
  | "overpayment"
  | "paid_before_issue"
  | "has_payments"
  | "invalid_reason"
  | "not_found";

/** Payments are sale records, so their checks (amount, date…) can fail with the record errors too. */
export type InvoiceResult<T> = { ok: true; value: T } | { ok: false; error: InvoiceError | BusinessError; message: string };
const fail = <T>(error: InvoiceError, message: string): InvoiceResult<T> => ({ ok: false, error, message });

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const daysBetween = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

export const invoiceLabel = (n: number) => `INV-${String(n).padStart(4, "0")}`;
export const receiptLabel = (n: number) => `RCT-${String(n).padStart(4, "0")}`;

export function checkCustomer(input: { name: string; phone: string | null }): InvoiceResult<{ name: string; phoneE164: string | null }> {
  const name = tidy(input.name);
  if (name.length < CUSTOMER_NAME_MIN || name.length > CUSTOMER_NAME_MAX) return fail("invalid_customer", "Give the customer a name of 2 to 60 characters.");
  const raw = input.phone === null ? "" : input.phone.trim();
  if (raw === "") return { ok: true, value: { name, phoneE164: null } };
  const phone = normalizeGhanaPhone(raw);
  if (!phone.ok) return fail("invalid_phone", "That doesn't look like a Ghana mobile number. Leave it empty if you don't have it.");
  return { ok: true, value: { name, phoneE164: phone.phone.e164 } };
}

export type InvoiceInput = {
  id: string;
  number: number;
  customerId: string;
  category: InvoiceCategory;
  lines: Array<{ description: string; quantity: number; unitPrice: Pesewas }>;
  issuedOn: string;
  dueOn: string;
  paymentNote: string | null;
  now: Date;
};

export function createInvoice(input: InvoiceInput): InvoiceResult<Invoice> {
  if (input.lines.length === 0) return fail("no_lines", "Add at least one item.");
  if (input.lines.length > MAX_LINES) return fail("too_many_lines", `An invoice can have up to ${MAX_LINES} items.`);
  const lines: InvoiceLine[] = [];
  let total = ZERO;
  for (const line of input.lines) {
    const description = tidy(line.description);
    if (description.length < 1 || description.length > LINE_TEXT_MAX) return fail("invalid_line", `Describe each item in up to ${LINE_TEXT_MAX} characters.`);
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) return fail("invalid_line", "Each quantity must be a whole number from 1 to 9,999.");
    if (!Number.isSafeInteger(line.unitPrice) || line.unitPrice <= 0) return fail("invalid_line", "Each price must be above zero.");
    const amount = line.unitPrice * line.quantity;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(total + amount)) return fail("invalid_line", "That total is too large.");
    total = add(total, amount as Pesewas);
    lines.push({ description, quantity: line.quantity, unitPrice: line.unitPrice });
  }
  if (!validDay(input.issuedOn) || !validDay(input.dueOn)) return fail("invalid_date", "That date isn't valid.");
  if (input.issuedOn > dayOf(input.now)) return fail("future_date", "The invoice date can't be in the future.");
  if (input.dueOn < input.issuedOn) return fail("due_before_issue", "The due date can't be before the invoice date.");
  if (daysBetween(input.issuedOn, input.dueOn) > MAX_DUE_DAYS) return fail("due_too_far", "The due date must be within a year of the invoice date.");
  const paymentNote = input.paymentNote === null ? null : tidy(input.paymentNote) || null;
  if (paymentNote !== null && paymentNote.length > PAYMENT_NOTE_MAX) return fail("invalid_note", `Keep "how to pay" under ${PAYMENT_NOTE_MAX} characters.`);
  return {
    ok: true,
    value: {
      id: input.id,
      number: input.number,
      customerId: input.customerId,
      category: input.category,
      lines,
      total,
      issuedOn: input.issuedOn,
      dueOn: input.dueOn,
      paymentNote,
      createdAt: input.now.toISOString(),
      cancelledAt: null,
      cancelReason: null,
    },
  };
}

export type InvoiceStatus = "unpaid" | "part_paid" | "paid" | "cancelled";

export type InvoiceState = {
  paid: Pesewas;
  outstanding: Pesewas;
  status: InvoiceStatus;
  /** Past the due date with money still owed. */
  overdue: boolean;
  /** Live payments on this invoice, oldest first. */
  payments: BusinessEntry[];
};

/** Payments are the non-cancelled sale records linked to the invoice. */
export function invoiceState(invoice: Invoice, entries: readonly BusinessEntry[], now: Date): InvoiceState {
  const payments = entries
    .filter((e) => e.invoiceId === invoice.id && e.voidedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const paid = payments.reduce((sum, e) => add(sum, e.amount), ZERO);
  if (invoice.cancelledAt !== null) return { paid, outstanding: ZERO, status: "cancelled", overdue: false, payments };
  const outstanding = paid >= invoice.total ? ZERO : subtract(invoice.total, paid);
  const status: InvoiceStatus = outstanding === 0 ? "paid" : paid > 0 ? "part_paid" : "unpaid";
  return { paid, outstanding, status, overdue: outstanding > 0 && invoice.dueOn < dayOf(now), payments };
}

export type PaymentInput = { id: string; receiptNumber: number; amount: Pesewas; method: PaymentMethod; occurredOn: string; now: Date };

/** A payment on an invoice: a sale record linked to it, with a receipt number. */
export function recordInvoicePayment(invoice: Invoice | undefined, entries: readonly BusinessEntry[], input: PaymentInput): InvoiceResult<BusinessEntry> {
  if (!invoice) return fail("not_found", "That invoice wasn't found.");
  const state = invoiceState(invoice, entries, input.now);
  if (state.status === "cancelled") return fail("invoice_cancelled", "This invoice was cancelled.");
  if (state.status === "paid") return fail("already_paid", "This invoice is already fully paid.");
  if (input.amount > state.outstanding) return fail("overpayment", "That's more than what is still owed on this invoice.");
  if (validDay(input.occurredOn) && input.occurredOn < invoice.issuedOn) return fail("paid_before_issue", "The payment date can't be before the invoice date.");
  const r = recordEntry(entries, {
    id: input.id,
    kind: "sale",
    amount: input.amount,
    category: invoice.category,
    method: input.method,
    note: invoiceLabel(invoice.number),
    occurredOn: input.occurredOn,
    now: input.now,
  });
  return r.ok ? { ok: true, value: { ...r.value, invoiceId: invoice.id, receiptNumber: input.receiptNumber } } : r;
}

/** Cancel an invoice that has no payments. It stays in the list, marked cancelled. */
export function cancelInvoice(invoice: Invoice | undefined, entries: readonly BusinessEntry[], reason: string, now: Date): InvoiceResult<Invoice> {
  if (!invoice) return fail("not_found", "That invoice wasn't found.");
  if (invoice.cancelledAt !== null) return fail("invoice_cancelled", "This invoice was already cancelled.");
  if (invoiceState(invoice, entries, now).payments.length > 0) return fail("has_payments", "This invoice has payments. Cancel those first if they were wrong.");
  const why = tidy(reason);
  if (why.length < 3 || why.length > 120) return fail("invalid_reason", "Say briefly why you're cancelling it.");
  return { ok: true, value: { ...invoice, cancelledAt: now.toISOString(), cancelReason: why } };
}

export type CustomerBalance = { customerId: string; outstanding: Pesewas; overdue: Pesewas; invoices: number };

/** What each customer still owes, most first. Customers who owe nothing are left out. */
export function outstandingByCustomer(invoices: readonly Invoice[], entries: readonly BusinessEntry[], now: Date): CustomerBalance[] {
  const byCustomer = new Map<string, CustomerBalance>();
  for (const invoice of invoices) {
    const s = invoiceState(invoice, entries, now);
    if (s.outstanding === 0) continue;
    const b = byCustomer.get(invoice.customerId) ?? { customerId: invoice.customerId, outstanding: ZERO, overdue: ZERO, invoices: 0 };
    b.outstanding = add(b.outstanding, s.outstanding);
    if (s.overdue) b.overdue = add(b.overdue, s.outstanding);
    b.invoices++;
    byCustomer.set(invoice.customerId, b);
  }
  return [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding);
}
