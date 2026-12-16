/**
 * Payment requests and receipts as plain text, for the owner to share
 * themselves (SMS, a chat app, print). Nothing is sent by the app.
 */

import type { BusinessEntry, BusinessProfile } from "../../../src/business.js";
import { invoiceLabel, invoiceState, receiptLabel, type Customer, type Invoice } from "../../../src/business-invoices.js";
import { formatCedis } from "../../../src/money.js";
import type { Strings } from "../i18n";

/** "Wed 16 Dec". */
export const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function paymentRequestText(t: Strings, profile: BusinessProfile, invoice: Invoice, customer: Customer | undefined, entries: readonly BusinessEntry[], now: Date): string {
  const st = invoiceState(invoice, entries, now);
  return t.business.msg.request({
    customer: customer?.name ?? "",
    business: profile.name,
    invoice: invoiceLabel(invoice.number),
    issued: dayLabel(invoice.issuedOn),
    total: formatCedis(invoice.total),
    paid: st.paid > 0 ? formatCedis(st.paid) : null,
    owed: formatCedis(st.outstanding),
    due: dayLabel(invoice.dueOn),
    items: invoice.lines.map((l) => `- ${l.description} × ${l.quantity}: ${formatCedis((l.unitPrice * l.quantity) as typeof l.unitPrice)}`),
    howToPay: invoice.paymentNote,
  });
}

export function receiptText(t: Strings, profile: BusinessProfile, payment: BusinessEntry, invoice: Invoice, customer: Customer | undefined): string {
  return t.business.msg.receipt({
    business: profile.name,
    label: receiptLabel(payment.receiptNumber ?? 0),
    customer: customer?.name ?? "",
    amount: formatCedis(payment.amount),
    method: t.business.methods[payment.method],
    day: dayLabel(payment.occurredOn),
    invoice: invoiceLabel(invoice.number),
    total: formatCedis(invoice.total),
    cancelled: payment.voidReason,
  });
}
