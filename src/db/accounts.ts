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

/** connected: usable. expired: the provider's permission ended (reconnect). revoked: the user disconnected it. */
export type ConnectionStatus = "connected" | "expired" | "revoked";

/** An account as the "Accounts" screen shows it, whatever its status. */
export type ManagedAccount = AccountRecord & {
  /** The user's own name for it (e.g. "Chop money"); null shows the provider's name. */
  nickname: string | null;
  status: ConnectionStatus;
  linkedAt: string;
  consentExpiresAt: string | null;
  isDefault: boolean;
  /** ACC-10: business accounts are shown in Business mode, apart from personal money. */
  purpose: AccountPurpose;
};

export const ACCOUNT_PURPOSES = ["personal", "business"] as const;
export type AccountPurpose = (typeof ACCOUNT_PURPOSES)[number];

export type LinkRequestStatus = "waiting" | "approved" | "declined" | "finished";
export type LinkRequest = {
  id: string;
  userId: string;
  providerId: string;
  providerLinkId: string;
  /** Known once the provider says the user approved. */
  providerAccountRef: string | null;
  identifierMasked: string;
  /** Set when this reconnects an account the user already has. */
  accountId: string | null;
  status: LinkRequestStatus;
  createdAt: string;
  expiresAt: string;
};

type AccountRow = {
  id: string;
  user_id: string;
  provider_id: string;
  kind: AccountRecord["kind"];
  display_name: string;
  identifier_masked: string;
  provider_account_ref: string;
  linked_at: string;
  nickname: string | null;
  consent_expires_at: string | null;
  revoked_at: string | null;
  purpose: AccountPurpose;
};

const toRecord = (r: AccountRow): AccountRecord => ({
  id: r.id,
  userId: r.user_id,
  providerId: r.provider_id,
  kind: r.kind,
  // The user's own name wins everywhere the account is shown (payments, rules, the assistant).
  displayName: r.nickname ?? r.display_name,
  identifierMasked: r.identifier_masked,
  providerAccountRef: r.provider_account_ref,
});

const statusOf = (r: AccountRow, now: Date): ConnectionStatus =>
  r.revoked_at !== null ? "revoked" : r.consent_expires_at !== null && r.consent_expires_at <= now.toISOString() ? "expired" : "connected";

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

  /** Link a new account, or bring back one the user disconnected or whose permission expired. */
  linkAccount(account: AccountRecord, now: Date, consentExpiresAt: Date | null = null): void {
    if (/\d{5,}/.test(account.identifierMasked)) {
      throw new Error("identifierMasked must be masked: store at most 4 visible digits in a row.");
    }
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO financial_accounts (id, user_id, provider_id, kind, display_name, identifier_masked, provider_account_ref, linked_at, consent_expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(account.id, account.userId, account.providerId, account.kind, account.displayName, account.identifierMasked, account.providerAccountRef, now.toISOString(), consentExpiresAt?.toISOString() ?? null);
    });
  }

  /** The account linked to this provider account, if any (any user, any status). */
  findByProviderRef(providerId: string, providerAccountRef: string): { id: string; userId: string } | null {
    const row = this.db.prepare("SELECT id, user_id FROM financial_accounts WHERE provider_id = ? AND provider_account_ref = ?").get(providerId, providerAccountRef) as
      | { id: string; user_id: string }
      | undefined;
    return row ? { id: row.id, userId: row.user_id } : null;
  }

  /** Connect again: clears a disconnection and sets a new permission end date. */
  renewConnection(userId: string, accountId: string, consentExpiresAt: Date | null): boolean {
    const result = this.db
      .prepare("UPDATE financial_accounts SET revoked_at = NULL, consent_expires_at = ? WHERE id = ? AND user_id = ?")
      .run(consentExpiresAt?.toISOString() ?? null, accountId, userId);
    return result.changes === 1;
  }

  /** Accounts that can be used right now: connected, not disconnected, permission not expired. */
  accountsOf(userId: string, now: Date = new Date()): AccountRecord[] {
    return this.rowsOf(userId)
      .filter((r) => statusOf(r, now) === "connected")
      .map(toRecord);
  }

  /** Every account the user has linked, with its status (for the Accounts screen and for history). */
  allAccountsOf(userId: string, now: Date = new Date()): ManagedAccount[] {
    const defaultId = this.defaultAccountOf(userId);
    return this.rowsOf(userId).map((r) => ({
      ...toRecord(r),
      nickname: r.nickname,
      status: statusOf(r, now),
      linkedAt: r.linked_at,
      consentExpiresAt: r.consent_expires_at,
      isDefault: r.id === defaultId,
      purpose: r.purpose,
    }));
  }

  /** True only if the account exists and belongs to this user (used before preparing payments). */
  owns(userId: string, accountId: string): boolean {
    return this.db.prepare("SELECT 1 FROM financial_accounts WHERE id = ? AND user_id = ?").get(accountId, userId) !== undefined;
  }

  setPurpose(userId: string, accountId: string, purpose: AccountPurpose): boolean {
    return this.db.prepare("UPDATE financial_accounts SET purpose = ? WHERE id = ? AND user_id = ?").run(purpose, accountId, userId).changes === 1;
  }

  setNickname(userId: string, accountId: string, nickname: string | null): boolean {
    return this.db.prepare("UPDATE financial_accounts SET nickname = ? WHERE id = ? AND user_id = ?").run(nickname, accountId, userId).changes === 1;
  }

  /** The account to pay from when the user doesn't say (PRD ACC-04); null means "ask". */
  defaultAccountOf(userId: string): string | null {
    const row = this.db.prepare("SELECT default_account_id FROM users WHERE id = ?").get(userId) as { default_account_id: string | null } | undefined;
    return row?.default_account_id ?? null;
  }

  setDefaultAccount(userId: string, accountId: string | null): void {
    this.db.prepare("UPDATE users SET default_account_id = ? WHERE id = ?").run(accountId, userId);
  }

  /** Disconnect: the account stays in history but can't be used, and stops being the default. */
  revoke(userId: string, accountId: string, now: Date): boolean {
    let changed = false;
    inTransaction(this.db, () => {
      changed =
        this.db.prepare("UPDATE financial_accounts SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").run(now.toISOString(), accountId, userId)
          .changes === 1;
      if (changed) this.db.prepare("UPDATE users SET default_account_id = NULL WHERE id = ? AND default_account_id = ?").run(userId, accountId);
    });
    return changed;
  }

  /** Testing and demos: the provider's permission for this account ends now. */
  expireConnection(userId: string, accountId: string, now: Date): boolean {
    return this.db.prepare("UPDATE financial_accounts SET consent_expires_at = ? WHERE id = ? AND user_id = ?").run(now.toISOString(), accountId, userId).changes === 1;
  }

  // ---- adding and reconnecting accounts ---------------------------------------------

  addLinkRequest(request: LinkRequest): void {
    if (/\d{5,}/.test(request.identifierMasked)) throw new Error("identifierMasked must be masked.");
    this.db
      .prepare(
        `INSERT INTO account_link_requests (id, user_id, provider_id, provider_link_id, provider_account_ref, identifier_masked, account_id, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(request.id, request.userId, request.providerId, request.providerLinkId, request.providerAccountRef, request.identifierMasked, request.accountId, request.status, request.createdAt, request.expiresAt);
  }

  getLinkRequest(id: string): LinkRequest | null {
    const r = this.db.prepare("SELECT * FROM account_link_requests WHERE id = ?").get(id) as Record<string, string | null> | undefined;
    return r
      ? {
          id: r.id!,
          userId: r.user_id!,
          providerId: r.provider_id!,
          providerLinkId: r.provider_link_id!,
          providerAccountRef: r.provider_account_ref ?? null,
          identifierMasked: r.identifier_masked!,
          accountId: r.account_id ?? null,
          status: r.status as LinkRequestStatus,
          createdAt: r.created_at!,
          expiresAt: r.expires_at!,
        }
      : null;
  }

  /** Move a request on only from the status it is expected to be in (so two taps can't both finish it). */
  setLinkRequestStatus(id: string, from: LinkRequestStatus, to: LinkRequestStatus, providerAccountRef?: string): boolean {
    return (
      this.db
        .prepare("UPDATE account_link_requests SET status = ?, provider_account_ref = COALESCE(?, provider_account_ref) WHERE id = ? AND status = ?")
        .run(to, providerAccountRef ?? null, id, from).changes === 1
    );
  }

  private rowsOf(userId: string): AccountRow[] {
    return this.db.prepare("SELECT * FROM financial_accounts WHERE user_id = ? ORDER BY linked_at, id").all(userId) as AccountRow[];
  }
}
