/**
 * Saving business profiles and their sales and expense records (BIZ-001).
 *
 * The checks live in the tested core (src/business.ts); this layer saves what
 * the core accepted. The database itself refuses to change or delete a record,
 * except to cancel it once.
 */

import type { BusinessEntry, BusinessProfile, DayRange } from "../business.js";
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
};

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
});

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

  /** Newest day first; within a day, the latest recorded first. */
  entries(businessId: string, range?: DayRange): BusinessEntry[] {
    const rows = range
      ? this.db
          .prepare("SELECT * FROM business_entries WHERE business_id = ? AND occurred_on BETWEEN ? AND ? ORDER BY occurred_on DESC, position DESC")
          .all(businessId, range.from, range.to)
      : this.db.prepare("SELECT * FROM business_entries WHERE business_id = ? ORDER BY occurred_on DESC, position DESC").all(businessId);
    return (rows as EntryRow[]).map(toEntry);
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
          `INSERT INTO business_entries (id, business_id, kind, amount_minor, category, method, note, occurred_on, created_at, voided_at, void_reason, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(e.id, businessId, e.kind, e.amount, e.category, e.method, e.note, e.occurredOn, e.createdAt, e.voidedAt, e.voidReason, next);
    });
  }

  /** Save a cancellation the core accepted. */
  saveVoid(businessId: string, e: BusinessEntry): void {
    this.db.prepare("UPDATE business_entries SET voided_at = ?, void_reason = ? WHERE business_id = ? AND id = ?").run(e.voidedAt, e.voidReason, businessId, e.id);
  }
}
