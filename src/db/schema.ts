/**
 * Database structure (PRD §23 data model), as ordered migrations.
 *
 * Written for SQLite (Node's built-in node:sqlite) in development and tests.
 * The production database is not decided yet (PRD: cloud provider unresolved);
 * the SQL avoids SQLite-only features where it can, apart from STRICT tables.
 *
 * Rules built into the structure:
 *  - Money is INTEGER pesewas only. STRICT tables reject 10.5 or "10".
 *  - Statuses are checked against the lifecycle's list.
 *  - Transaction history is append-only: updates and deletes are refused.
 *  - There is nowhere to store a PIN, password or OTP. (A test checks every column.)
 *  - Account numbers are stored masked; the full number stays with the provider.
 */

import { TRANSACTION_STATUSES } from "../lifecycle.js";

const statusList = TRANSACTION_STATUSES.map((s) => `'${s}'`).join(", ");

export const MIGRATIONS: readonly string[] = [
  // 1: users, accounts, transactions, history, provider callbacks
  `
  CREATE TABLE users (
    id                 TEXT PRIMARY KEY,
    display_name       TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'tw')),
    created_at         TEXT NOT NULL
  ) STRICT;

  CREATE TABLE financial_accounts (
    id                  TEXT PRIMARY KEY,
    user_id             TEXT NOT NULL REFERENCES users(id),
    provider_id         TEXT NOT NULL,
    kind                TEXT NOT NULL CHECK (kind IN ('mobile_money', 'bank')),
    display_name        TEXT NOT NULL,
    identifier_masked   TEXT NOT NULL,
    provider_account_ref TEXT NOT NULL,
    linked_at           TEXT NOT NULL,
    UNIQUE (provider_id, provider_account_ref)
  ) STRICT;
  CREATE INDEX financial_accounts_user ON financial_accounts(user_id);

  CREATE TABLE transactions (
    id                      TEXT PRIMARY KEY,
    user_id                 TEXT NOT NULL REFERENCES users(id),
    status                  TEXT NOT NULL CHECK (status IN (${statusList})),
    currency                TEXT NOT NULL DEFAULT 'GHS' CHECK (currency = 'GHS'),
    amount_minor            INTEGER NOT NULL CHECK (amount_minor > 0),
    fee_minor               INTEGER CHECK (fee_minor IS NULL OR fee_minor >= 0),
    source_account_id       TEXT NOT NULL REFERENCES financial_accounts(id),
    recipient_id            TEXT NOT NULL,
    confirmed_details_json  TEXT,
    authorisation_reference TEXT,
    provider_reference      TEXT UNIQUE,
    idempotency_key         TEXT,
    version                 INTEGER NOT NULL DEFAULT 1,
    created_at              TEXT NOT NULL,
    updated_at              TEXT NOT NULL,
    UNIQUE (user_id, idempotency_key)
  ) STRICT;
  CREATE INDEX transactions_user ON transactions(user_id, created_at);

  CREATE TABLE transaction_events (
    transaction_id TEXT NOT NULL REFERENCES transactions(id),
    seq            INTEGER NOT NULL,
    from_status    TEXT NOT NULL CHECK (from_status IN (${statusList})),
    to_status      TEXT NOT NULL CHECK (to_status IN (${statusList})),
    event          TEXT NOT NULL,
    at             TEXT NOT NULL,
    PRIMARY KEY (transaction_id, seq)
  ) STRICT;

  CREATE TRIGGER transaction_events_no_update BEFORE UPDATE ON transaction_events
  BEGIN SELECT RAISE(ABORT, 'transaction history is append-only'); END;
  CREATE TRIGGER transaction_events_no_delete BEFORE DELETE ON transaction_events
  BEGIN SELECT RAISE(ABORT, 'transaction history is append-only'); END;

  CREATE TABLE provider_callbacks (
    id                 INTEGER PRIMARY KEY,
    transaction_id     TEXT NOT NULL REFERENCES transactions(id),
    provider_reference TEXT NOT NULL,
    status             TEXT NOT NULL CHECK (status IN ('processing', 'successful', 'failed', 'pending', 'unknown')),
    channel            TEXT NOT NULL CHECK (channel IN ('submit_response', 'status_query', 'webhook')),
    received_at        TEXT NOT NULL,
    dedupe_key         TEXT NOT NULL UNIQUE
  ) STRICT;
  CREATE INDEX provider_callbacks_tx ON provider_callbacks(transaction_id, received_at);
  `,
];
