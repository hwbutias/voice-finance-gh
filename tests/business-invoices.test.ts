import { describe, expect, it } from "vitest";
import { summarizeBusiness, voidEntry, periodRange, type BusinessEntry } from "../src/business.js";
import {
  cancelInvoice,
  checkCustomer,
  createInvoice,
  invoiceLabel,
  invoiceState,
  outstandingByCustomer,
  receiptLabel,
  recordInvoicePayment,
  type Invoice,
  type InvoiceInput,
} from "../src/business-invoices.js";
import { cedis, pesewas } from "../src/money.js";

const NOW = new Date("2026-12-16T15:00:00Z");
const input = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  id: "inv1",
  number: 1,
  customerId: "c1",
  category: "goods",
  lines: [
    { description: " Bag of  rice ", quantity: 2, unitPrice: cedis(450) },
    { description: "Cooking oil", quantity: 3, unitPrice: pesewas(8_550) },
  ],
  issuedOn: "2026-12-10",
  dueOn: "2026-12-15",
  paymentNote: " MoMo 024 412 3456 ",
  now: NOW,
  ...over,
});
const make = (over: Partial<InvoiceInput> = {}): Invoice => {
  const r = createInvoice(input(over));
  if (!r.ok) throw new Error(r.message);
  return r.value;
};
const pay = (invoice: Invoice, entries: BusinessEntry[], amount: number, receipt: number, occurredOn = "2026-12-12") => {
  const r = recordInvoicePayment(invoice, entries, { id: `p${receipt}`, receiptNumber: receipt, amount: pesewas(amount), method: "momo", occurredOn, now: NOW });
  if (!r.ok) throw new Error(r.message);
  return [...entries, r.value];
};

describe("customers", () => {
  it("tidies the name and keeps the phone in one form; the phone is optional", () => {
    expect(checkCustomer({ name: "  Auntie   Esi ", phone: "024 412 3456" })).toEqual({ ok: true, value: { name: "Auntie Esi", phoneE164: "+233244123456" } });
    expect(checkCustomer({ name: "Kojo", phone: "  " })).toEqual({ ok: true, value: { name: "Kojo", phoneE164: null } });
    expect(checkCustomer({ name: "K", phone: null })).toMatchObject({ ok: false, error: "invalid_customer" });
    expect(checkCustomer({ name: "Kojo", phone: "12345" })).toMatchObject({ ok: false, error: "invalid_phone" });
  });
});

describe("creating an invoice", () => {
  it("adds up the items exactly, in pesewas", () => {
    const invoice = make();
    expect(invoice.total).toBe(cedis(900) + pesewas(25_650));
    expect(invoice.lines[0]).toEqual({ description: "Bag of rice", quantity: 2, unitPrice: cedis(450) });
    expect(invoice.paymentNote).toBe("MoMo 024 412 3456");
    expect(invoiceLabel(invoice.number)).toBe("INV-0001");
    expect(receiptLabel(12)).toBe("RCT-0012");
  });

  it("checks items and dates", () => {
    expect(createInvoice(input({ lines: [] }))).toMatchObject({ error: "no_lines" });
    expect(createInvoice(input({ lines: Array(21).fill({ description: "x", quantity: 1, unitPrice: cedis(1) }) }))).toMatchObject({ error: "too_many_lines" });
    expect(createInvoice(input({ lines: [{ description: " ", quantity: 1, unitPrice: cedis(1) }] }))).toMatchObject({ error: "invalid_line" });
    expect(createInvoice(input({ lines: [{ description: "x", quantity: 0, unitPrice: cedis(1) }] }))).toMatchObject({ error: "invalid_line" });
    expect(createInvoice(input({ lines: [{ description: "x", quantity: 1.5, unitPrice: cedis(1) }] }))).toMatchObject({ error: "invalid_line" });
    expect(createInvoice(input({ lines: [{ description: "x", quantity: 1, unitPrice: pesewas(0) }] }))).toMatchObject({ error: "invalid_line" });
    expect(createInvoice(input({ issuedOn: "2026-12-17", dueOn: "2026-12-20" }))).toMatchObject({ error: "future_date" });
    expect(createInvoice(input({ dueOn: "2026-12-09" }))).toMatchObject({ error: "due_before_issue" });
    expect(createInvoice(input({ dueOn: "2027-12-11" }))).toMatchObject({ error: "due_too_far" });
    expect(createInvoice(input({ dueOn: "2026-13-01" }))).toMatchObject({ error: "invalid_date" });
  });
});

describe("paying an invoice", () => {
  const invoice = make({ lines: [{ description: "Rice", quantity: 1, unitPrice: cedis(500) }] });

  it("is unpaid and overdue after the due date", () => {
    expect(invoiceState(invoice, [], NOW)).toMatchObject({ paid: 0, outstanding: cedis(500), status: "unpaid", overdue: true });
    expect(invoiceState(make({ dueOn: "2026-12-16" }), [], NOW).overdue).toBe(false);
  });

  it("a payment is a sale record linked to the invoice, with a receipt number", () => {
    const entries = pay(invoice, [], cedis(200), 1);
    expect(entries[0]).toMatchObject({ kind: "sale", category: "goods", method: "momo", amount: cedis(200), note: "INV-0001", invoiceId: "inv1", receiptNumber: 1 });
    expect(invoiceState(invoice, entries, NOW)).toMatchObject({ paid: cedis(200), outstanding: cedis(300), status: "part_paid" });
    // And it counts as a sale on the day it was paid, not when the invoice was issued.
    expect(summarizeBusiness(entries, { from: "2026-12-12", to: "2026-12-12" }, NOW).sales).toBe(cedis(200));
    const paid = pay(invoice, entries, cedis(300), 2);
    expect(invoiceState(invoice, paid, NOW)).toMatchObject({ outstanding: 0, status: "paid", overdue: false });
  });

  it("refuses overpaying, paying a paid invoice, and dates before the invoice", () => {
    const base = { id: "x", receiptNumber: 9, method: "cash" as const, occurredOn: "2026-12-12", now: NOW };
    expect(recordInvoicePayment(invoice, [], { ...base, amount: cedis(501) })).toMatchObject({ error: "overpayment" });
    expect(recordInvoicePayment(invoice, pay(invoice, [], cedis(500), 1), { ...base, amount: cedis(1) })).toMatchObject({ error: "already_paid" });
    expect(recordInvoicePayment(invoice, [], { ...base, amount: cedis(5), occurredOn: "2026-12-09" })).toMatchObject({ error: "paid_before_issue" });
    expect(recordInvoicePayment(invoice, [], { ...base, amount: cedis(5), occurredOn: "2026-12-17" })).toMatchObject({ error: "future_date" });
    expect(recordInvoicePayment(undefined, [], { ...base, amount: cedis(5) })).toMatchObject({ error: "not_found" });
  });

  it("a cancelled payment makes the money owed again", () => {
    const entries = pay(invoice, [], cedis(500), 1);
    const voided = voidEntry(entries[0], "Customer's MoMo reversed", NOW);
    if (!voided.ok) throw new Error();
    expect(invoiceState(invoice, [voided.value], NOW)).toMatchObject({ paid: 0, outstanding: cedis(500), status: "unpaid" });
  });
});

describe("cancelling an invoice", () => {
  const invoice = make();
  it("only without payments, with a reason", () => {
    expect(cancelInvoice(invoice, pay(invoice, [], cedis(10), 1), "wrong customer", NOW)).toMatchObject({ error: "has_payments" });
    expect(cancelInvoice(invoice, [], "no", NOW)).toMatchObject({ error: "invalid_reason" });
    const r = cancelInvoice(invoice, [], " Wrong customer ", NOW);
    expect(r).toMatchObject({ ok: true, value: { cancelReason: "Wrong customer", cancelledAt: NOW.toISOString() } });
    if (!r.ok) throw new Error();
    expect(invoiceState(r.value, [], NOW)).toMatchObject({ status: "cancelled", outstanding: 0, overdue: false });
    expect(cancelInvoice(r.value, [], "again please", NOW)).toMatchObject({ error: "invoice_cancelled" });
    expect(recordInvoicePayment(r.value, [], { id: "x", receiptNumber: 1, amount: cedis(1), method: "cash", occurredOn: "2026-12-12", now: NOW })).toMatchObject({ error: "invoice_cancelled" });
  });
});

describe("what customers still owe", () => {
  it("adds up each customer's open invoices, overdue part too", () => {
    const a = make({ id: "a", number: 1, customerId: "esi", lines: [{ description: "x", quantity: 1, unitPrice: cedis(100) }], dueOn: "2026-12-12" });
    const b = make({ id: "b", number: 2, customerId: "esi", lines: [{ description: "x", quantity: 1, unitPrice: cedis(50) }], dueOn: "2026-12-30" });
    const c = make({ id: "c", number: 3, customerId: "kojo", lines: [{ description: "x", quantity: 1, unitPrice: cedis(300) }], dueOn: "2026-12-30" });
    const d = make({ id: "d", number: 4, customerId: "ama", lines: [{ description: "x", quantity: 1, unitPrice: cedis(40) }] });
    const entries = pay(d, pay(a, [], cedis(30), 1), cedis(40), 2);
    expect(outstandingByCustomer([a, b, c, d], entries, NOW)).toEqual([
      { customerId: "kojo", outstanding: cedis(300), overdue: 0, invoices: 1 },
      { customerId: "esi", outstanding: cedis(120), overdue: cedis(70), invoices: 2 },
    ]);
    expect(periodRange("today", NOW).from).toBe("2026-12-16");
  });
});
