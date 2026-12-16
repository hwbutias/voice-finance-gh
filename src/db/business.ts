/**
 * Saving business profiles and their sales and expense records (BIZ-001).
 *
 * The checks live in the tested core (src/business.ts); this layer saves what
 * the core accepted. The database itself refuses to change or delete a record,
 * except to cancel it once.
 */

import type { BusinessEntry, BusinessProfile, DayRange } from "../business.js";
import type { Customer, Invoice } from "../business-invoices.js";
import type { StaffMember } from "../business-staff.js";
import { pesewas } from "../money.js";
import { inTransaction, type Database } from "./database.js";

type ProfileRow = { id: string; name: string; trade: string | null; created_at: string };
type EntryRow = {
  id: string;
  kind: BusinessEntry["kind"];
  amount_minor: number;
  category: BusinessEntry["category"];
  method: BusinessEntry["method"];
  note: string | null;
  occurred_on: string;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
  invoice_id: string | null;
  receipt_number: number | null;
  created_by: string | null;
};
type MemberRow = { id: string; business_id: string; name: string; phone_e164: string; role: StaffMember["role"]; added_at: string; removed_at: string | null };
type CustomerRow = { id: string; name: string; phone_e164: string | null; created_at: string };
type InvoiceRow = {
  id: string;
  number: number;
  customer_id: string;
  category: Invoice["category"];
  total_minor: number;
  issued_on: string;
  due_on: string;
  payment_note: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};
type LineRow = { invoice_id: string; description: string; quantity: number; unit_minor: number };

const toProfile = (r: ProfileRow): BusinessProfile => ({ id: r.id, name: r.name, trade: r.trade, createdAt: r.created_at });
const toEntry = (r: EntryRow): BusinessEntry => ({
  id: r.id,
  kind: r.kind,
  amount: pesewas(r.amount_minor),
  category: r.category,
  method: r.method,
  note: r.note,
  occurredOn: r.occurred_on,
  createdAt: r.created_at,
  voidedAt: r.voided_at,
  voidReason: r.void_reason,
  invoiceId: r.invoice_id,
  receiptNumber: r.receipt_number,
  recordedBy: r.created_by,
});
const toMember = (r: MemberRow): StaffMember => ({ id: r.id, name: r.name, phoneE164: r.phone_e164, role: r.role, addedAt: r.added_at, removedAt: r.removed_at });

/** How a signed-in user is linked to a business: as its owner, or as current staff. */
export type BusinessAccess = { profile: BusinessProfile; role: "owner" } | { profile: BusinessProfile; role: StaffMember["role"]; member: StaffMember };
const toCustomer = (r: CustomerRow): Customer => ({ id: r.id, name: r.name, phoneE164: r.phone_e164, createdAt: r.created_at });

export class BusinessRepository {
  constructor(private readonly db: Database) {}

  profileForUser(userId: string): BusinessProfile | null {
    const row = this.db.prepare("SELECT id, name, trade, created_at FROM businesses WHERE user_id = ?").get(userId) as ProfileRow | undefined;
    return row ? toProfile(row) : null;
  }

  /** Create the user's business, or rename it if it exists. */
  saveProfile(userId: string, id: string, profile: { name: string; trade: string | null }, now: Date): BusinessProfile {
    const at = now.toISOString();
    this.db
      .prepare(
        `INSERT INTO businesses (id, user_id, name, trade, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET name = excluded.name, trade = excluded.trade, updated_at = excluded.updated_at`,
      )
      .run(id, userId, profile.name, profile.trade, at, at);
    return this.profileForUser(userId)!;
  }

  /** Newest day first; within a day, the latest recorded first. With `recordedBy`, only that staff member's records. */
  entries(businessId: string, range?: DayRange, recordedBy?: string): BusinessEntry[] {
    const where = ["business_id = ?"];
    const args: string[] = [businessId];
    if (range) {
      where.push("occurred_on BETWEEN ? AND ?");
      args.push(range.from, range.to);
    }
    if (recordedBy !== undefined) {
      where.push("created_by = ?");
      args.push(recordedBy);
    }
    const rows = this.db.prepare(`SELECT * FROM business_entries WHERE ${where.join(" AND ")} ORDER BY occurred_on DESC, position DESC`).all(...args);
    return (rows as EntryRow[]).map(toEntry);
  }

  /**
   * The business this user may use: their own if they have one, otherwise the
   * one whose current staff list has their signed-in phone number.
   */
  accessForUser(userId: string): BusinessAccess | null {
    const own = this.profileForUser(userId);
    if (own) return { profile: own, role: "owner" };
    const row = this.db
      .prepare(
        `SELECT m.* FROM business_members m JOIN users u ON u.phone_e164 = m.phone_e164
         WHERE u.id = ? AND m.removed_at IS NULL`,
      )
      .get(userId) as MemberRow | undefined;
    if (!row) return null;
    const business = this.db.prepare("SELECT id, name, trade, created_at FROM businesses WHERE id = ?").get(row.business_id) as ProfileRow | undefined;
    if (!business) return null;
    const member = toMember(row);
    return { profile: toProfile(business), role: member.role, member };
  }

  /** The owner's signed-in phone number, if they signed in with one. */
  ownerPhone(businessId: string): string | null {
    const row = this.db.prepare("SELECT u.phone_e164 FROM businesses b JOIN users u ON u.id = b.user_id WHERE b.id = ?").get(businessId) as { phone_e164: string | null } | undefined;
    return row?.phone_e164 ?? null;
  }

  /** Current staff first, then those removed; each group oldest first. */
  members(businessId: string): StaffMember[] {
    return (this.db.prepare("SELECT * FROM business_members WHERE business_id = ? ORDER BY removed_at IS NOT NULL, added_at, id").all(businessId) as MemberRow[]).map(toMember);
  }

  member(businessId: string, id: string): StaffMember | undefined {
    const row = this.db.prepare("SELECT * FROM business_members WHERE business_id = ? AND id = ?").get(businessId, id) as MemberRow | undefined;
    return row ? toMember(row) : undefined;
  }

  /** Whether this number is current staff of any business (a phone can be staff in one place at a time). */
  isStaffAnywhere(phoneE164: string): boolean {
    return this.db.prepare("SELECT 1 FROM business_members WHERE phone_e164 = ? AND removed_at IS NULL").get(phoneE164) !== undefined;
  }

  addMember(businessId: string, m: StaffMember): void {
    this.db
      .prepare("INSERT INTO business_members (id, business_id, name, phone_e164, role, added_at, removed_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(m.id, businessId, m.name, m.phoneE164, m.role, m.addedAt, m.removedAt);
  }

  saveRemoval(businessId: string, m: StaffMember): void {
    this.db.prepare("UPDATE business_members SET removed_at = ? WHERE business_id = ? AND id = ?").run(m.removedAt, businessId, m.id);
  }

  entry(businessId: string, id: string): BusinessEntry | undefined {
    const row = this.db.prepare("SELECT * FROM business_entries WHERE business_id = ? AND id = ?").get(businessId, id) as EntryRow | undefined;
    return row ? toEntry(row) : undefined;
  }

  add(businessId: string, e: BusinessEntry): void {
    inTransaction(this.db, () => {
      const { next } = this.db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM business_entries WHERE business_id = ?").get(businessId) as { next: number };
      this.db
        .prepare(
          `INSERT INTO business_entries (id, business_id, kind, amount_minor, category, method, note, occurred_on, created_at, voided_at, void_reason, position, invoice_id, receipt_number, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(e.id, businessId, e.kind, e.amount, e.category, e.method, e.note, e.occurredOn, e.createdAt, e.voidedAt, e.voidReason, next, e.invoiceId, e.receiptNumber, e.recordedBy);
    });
  }

  /** Save a cancellation the core accepted. */
  saveVoid(businessId: string, e: BusinessEntry): void {
    this.db.prepare("UPDATE business_entries SET voided_at = ?, void_reason = ? WHERE business_id = ? AND id = ?").run(e.voidedAt, e.voidReason, businessId, e.id);
  }

  customers(businessId: string): Customer[] {
    return (this.db.prepare("SELECT id, name, phone_e164, created_at FROM business_customers WHERE business_id = ? ORDER BY name COLLATE NOCASE").all(businessId) as CustomerRow[]).map(toCustomer);
  }

  customer(businessId: string, id: string): Customer | undefined {
    const row = this.db.prepare("SELECT id, name, phone_e164, created_at FROM business_customers WHERE business_id = ? AND id = ?").get(businessId, id) as CustomerRow | undefined;
    return row ? toCustomer(row) : undefined;
  }

  addCustomer(businessId: string, c: Customer): void {
    this.db.prepare("INSERT INTO business_customers (id, business_id, name, phone_e164, created_at) VALUES (?, ?, ?, ?, ?)").run(c.id, businessId, c.name, c.phoneE164, c.createdAt);
  }

  /** Newest first. */
  invoices(businessId: string): Invoice[] {
    const rows = this.db.prepare("SELECT * FROM business_invoices WHERE business_id = ? ORDER BY number DESC").all(businessId) as InvoiceRow[];
    const lines = this.db
      .prepare("SELECT l.invoice_id, l.description, l.quantity, l.unit_minor FROM business_invoice_lines l JOIN business_invoices i ON i.id = l.invoice_id WHERE i.business_id = ? ORDER BY l.position")
      .all(businessId) as LineRow[];
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      customerId: r.customer_id,
      category: r.category,
      lines: lines.filter((l) => l.invoice_id === r.id).map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: pesewas(l.unit_minor) })),
      total: pesewas(r.total_minor),
      issuedOn: r.issued_on,
      dueOn: r.due_on,
      paymentNote: r.payment_note,
      createdAt: r.created_at,
      cancelledAt: r.cancelled_at,
      cancelReason: r.cancel_reason,
    }));
  }

  invoice(businessId: string, id: string): Invoice | undefined {
    return this.invoices(businessId).find((i) => i.id === id);
  }

  nextInvoiceNumber(businessId: string): number {
    return (this.db.prepare("SELECT COALESCE(MAX(number), 0) + 1 AS n FROM business_invoices WHERE business_id = ?").get(businessId) as { n: number }).n;
  }

  nextReceiptNumber(businessId: string): number {
    return (this.db.prepare("SELECT COALESCE(MAX(receipt_number), 0) + 1 AS n FROM business_entries WHERE business_id = ?").get(businessId) as { n: number }).n;
  }

  addInvoice(businessId: string, invoice: Invoice): void {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO business_invoices (id, business_id, number, customer_id, category, total_minor, issued_on, due_on, payment_note, created_at, cancelled_at, cancel_reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(invoice.id, businessId, invoice.number, invoice.customerId, invoice.category, invoice.total, invoice.issuedOn, invoice.dueOn, invoice.paymentNote, invoice.createdAt, invoice.cancelledAt, invoice.cancelReason);
      const line = this.db.prepare("INSERT INTO business_invoice_lines (invoice_id, position, description, quantity, unit_minor) VALUES (?, ?, ?, ?, ?)");
      invoice.lines.forEach((l, i) => line.run(invoice.id, i + 1, l.description, l.quantity, l.unitPrice));
    });
  }

  saveInvoiceCancel(businessId: string, invoice: Invoice): void {
    this.db.prepare("UPDATE business_invoices SET cancelled_at = ?, cancel_reason = ? WHERE business_id = ? AND id = ?").run(invoice.cancelledAt, invoice.cancelReason, businessId, invoice.id);
  }
}
