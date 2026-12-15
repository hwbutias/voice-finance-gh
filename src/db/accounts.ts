/**
 * Users and linked accounts. There are deliberately no credential fields:
 * signing in and approving payments happen with the identity provider and the
 * financial provider, never here.
 */

import { inTransaction, type Database } from "./database.js";

export type UserRecord = { id: string; displayName: string; preferredLanguage: "en" | "tw" };

export type AccountRecord = {
  id: string;
  userId: string;
  providerId: string;
  kind: "mobile_money" | "bank";
  displayName: string;
  /** Masked for display, e.g. "055 ••• 0487". The full number stays with the provider. */
  identifierMasked: string;
  /** The provider's reference for the linked account (from linkAccount). */
  providerAccountRef: string;
};

export class AccountRepository {
  constructor(private readonly db: Database) {}

  addUser(user: UserRecord, now: Date): void {
    this.db
      .prepare("INSERT INTO users (id, display_name, preferred_language, created_at) VALUES (?, ?, ?, ?)")
      .run(user.id, user.displayName, user.preferredLanguage, now.toISOString());
  }

  getUser(id: string): UserRecord | null {
    const row = this.db.prepare("SELECT id, display_name, preferred_language FROM users WHERE id = ?").get(id) as
      | { id: string; display_name: string; preferred_language: "en" | "tw" }
      | undefined;
    return row ? { id: row.id, displayName: row.display_name, preferredLanguage: row.preferred_language } : null;
  }

  linkAccount(account: AccountRecord, now: Date): void {
    if (/\d{5,}/.test(account.identifierMasked)) {
      throw new Error("identifierMasked must be masked: store at most 4 visible digits in a row.");
    }
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO financial_accounts (id, user_id, provider_id, kind, display_name, identifier_masked, provider_account_ref, linked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(account.id, account.userId, account.providerId, account.kind, account.displayName, account.identifierMasked, account.providerAccountRef, now.toISOString());
    });
  }

  accountsOf(userId: string): AccountRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM financial_accounts WHERE user_id = ? ORDER BY linked_at, id")
      .all(userId) as Array<Record<string, string>>;
    return rows.map((r) => ({
      id: r.id!,
      userId: r.user_id!,
      providerId: r.provider_id!,
      kind: r.kind as AccountRecord["kind"],
      displayName: r.display_name!,
      identifierMasked: r.identifier_masked!,
      providerAccountRef: r.provider_account_ref!,
    }));
  }

  /** True only if the account exists and belongs to this user (used before preparing payments). */
  owns(userId: string, accountId: string): boolean {
    return this.db.prepare("SELECT 1 FROM financial_accounts WHERE id = ? AND user_id = ?").get(accountId, userId) !== undefined;
  }
}
