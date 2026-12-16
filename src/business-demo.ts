/**
 * DEMO business records: a provisions shop's last two weeks, so Business mode
 * isn't empty. Used by the dev server's demo user and by the in-browser demo.
 * Built through the same checks as real records. Clearly labelled as demo.
 */

import { dayOf, recordEntry, voidEntry, type BusinessEntry, type EntryCategory, type EntryKind, type PaymentMethod } from "./business.js";
import { createInvoice, recordInvoicePayment, type Customer, type Invoice } from "./business-invoices.js";
import type { StaffMember } from "./business-staff.js";
import { cedis, pesewas } from "./money.js";

export const DEMO_BUSINESS = { name: "Akua's Provisions (demo)", trade: "Provisions shop" } as const;
/** DEMO helper who records sales as a Sales clerk. Sign in with this number on the dev server to see the staff view. */
export const DEMO_STAFF = { name: "Kofi (helper, demo)", phoneE164: "+233205550100" } as const;

// [days ago, kind, cedis, category, method, note, recorded by the demo helper]
const ROWS: Array<[number, EntryKind, number, EntryCategory, PaymentMethod, string | null, true?]> = [
  [13, "expense", 900, "stock", "momo", "Rice and oil from Makola"],
  [13, "sale", 420, "goods", "cash", null],
  [12, "sale", 380.5, "goods", "cash", null],
  [12, "expense", 30, "transport", "cash", "Trotro to Makola"],
  [11, "sale", 510, "goods", "momo", null],
  [10, "expense", 600, "rent", "bank", "Shop rent, December"],
  [9, "sale", 290, "goods", "cash", null],
  [8, "sale", 335, "goods", "cash", null],
  [8, "expense", 45, "utilities", "momo", "ECG prepaid"],
  [6, "sale", 460, "goods", "momo", null],
  [5, "sale", 300, "goods", "cash", null],
  [5, "expense", 250, "wages", "cash", "Kofi, helper"],
  [4, "sale", 275, "goods", "cash", null],
  [2, "expense", 750, "stock", "momo", "Sugar and milk"],
  [2, "sale", 410, "goods", "cash", null],
  [1, "sale", 365, "goods", "momo", null, true],
  [1, "expense", 20, "airtime_data", "momo", null],
  [0, "sale", 180, "goods", "cash", "Morning sales", true],
  [0, "expense", 15, "transport", "cash", null],
];

export const demoStaffId = (idPrefix = "DEMO-BIZ") => `${idPrefix}-STAFF-1`;

/** DEMO staff: one Sales clerk, added two weeks ago. */
export function demoStaff(now: Date, idPrefix = "DEMO-BIZ"): StaffMember[] {
  return [{ id: demoStaffId(idPrefix), ...DEMO_STAFF, role: "clerk", addedAt: new Date(now.getTime() - 14 * 86_400_000).toISOString(), removedAt: null }];
}

/** Demo records ending today. One was entered wrong and cancelled, to show how corrections look. */
export function demoBusinessEntries(now: Date, idPrefix = "DEMO-BIZ"): BusinessEntry[] {
  const entries: BusinessEntry[] = [];
  let n = 0;
  const add = (daysAgo: number, kind: EntryKind, amount: number, category: EntryCategory, method: PaymentMethod, note: string | null, byStaff?: true) => {
    const when = new Date(now.getTime() - daysAgo * 86_400_000);
    const r = recordEntry(entries, {
      id: `${idPrefix}-${String(++n).padStart(3, "0")}`,
      kind,
      amount: pesewas(Math.round(amount * 100)),
      category,
      method,
      note,
      occurredOn: dayOf(when),
      now: when,
      ...(byStaff ? { recordedBy: demoStaffId(idPrefix) } : {}),
    });
    if (r.ok) entries.push(r.value);
    return r.ok ? r.value : null;
  };
  for (const row of ROWS) add(...row);
  const wrong = add(3, "sale", 4_000, "goods", "cash", null);
  if (wrong) {
    const v = voidEntry(wrong, "Typed 4000, it was 400", new Date(now.getTime() - 3 * 86_400_000 + 60_000));
    if (v.ok) entries[entries.length - 1] = v.value;
    add(3, "sale", 400, "goods", "cash", null);
  }
  return entries;
}

/** DEMO customers and invoices: one paid, one part paid, one overdue. */
export function demoBusiness(now: Date, idPrefix = "DEMO-BIZ"): { entries: BusinessEntry[]; customers: Customer[]; invoices: Invoice[]; staff: StaffMember[] } {
  const entries = demoBusinessEntries(now, idPrefix);
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000);
  const customer = (id: string, name: string, phoneE164: string | null): Customer => ({ id: `${idPrefix}-CUS-${id}`, name, phoneE164, createdAt: at(14).toISOString() });
  const customers = [customer("1", "Auntie Esi (chop bar)", "+233201234567"), customer("2", "Kojo Mensah", null), customer("3", "St. Mary's School canteen", "+233551112222")];
  const howToPay = "MTN MoMo 024 412 3456 (Akua)";
  const plans: Array<{ customer: Customer; issued: number; due: number; lines: Invoice["lines"]; payments: Array<[number, number]> }> = [
    { customer: customers[0]!, issued: 12, due: 5, lines: [{ description: "Bag of rice (50 kg)", quantity: 2, unitPrice: cedis(450) }, { description: "Cooking oil (5 L)", quantity: 3, unitPrice: pesewas(8_550) }], payments: [[8, 1_156.5]] },
    { customer: customers[1]!, issued: 10, due: 3, lines: [{ description: "Provisions on credit", quantity: 1, unitPrice: cedis(250) }], payments: [] },
    { customer: customers[2]!, issued: 6, due: -4, lines: [{ description: "Sugar (bag)", quantity: 5, unitPrice: cedis(120) }, { description: "Tinned milk", quantity: 10, unitPrice: cedis(12) }], payments: [[2, 300]] },
  ];
  const invoices: Invoice[] = [];
  let receipt = 0;
  plans.forEach((plan, i) => {
    const made = createInvoice({
      id: `${idPrefix}-INV-${i + 1}`,
      number: i + 1,
      customerId: plan.customer.id,
      category: "goods",
      lines: plan.lines,
      issuedOn: dayOf(at(plan.issued)),
      dueOn: dayOf(at(plan.due)),
      paymentNote: howToPay,
      now: at(plan.issued),
    });
    if (!made.ok) return;
    invoices.push(made.value);
    for (const [daysAgo, amount] of plan.payments) {
      const paid = recordInvoicePayment(made.value, entries, {
        id: `${idPrefix}-PAY-${++receipt}`,
        receiptNumber: receipt,
        amount: pesewas(Math.round(amount * 100)),
        method: "momo",
        occurredOn: dayOf(at(daysAgo)),
        now: at(daysAgo),
      });
      if (paid.ok) entries.push(paid.value);
    }
  });
  return { entries, customers, invoices: invoices.reverse(), staff: demoStaff(now, idPrefix) };
}
