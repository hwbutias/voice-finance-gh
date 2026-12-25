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
import { STAFF_ROLES } from "../admin/roles.js";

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
  // 2: automation rules and executions; agent float, cash, transactions and reconciliations
  `
  CREATE TABLE automation_rules (
    id                     TEXT PRIMARY KEY,
    user_id                TEXT NOT NULL REFERENCES users(id),
    kind                   TEXT NOT NULL CHECK (kind = 'balance_cap'),
    name                   TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    source_account_id      TEXT NOT NULL REFERENCES financial_accounts(id),
    destination_account_id TEXT NOT NULL REFERENCES financial_accounts(id),
    max_balance_minor      INTEGER NOT NULL CHECK (max_balance_minor >= 0),
    min_transfer_minor     INTEGER NOT NULL CHECK (min_transfer_minor >= 0),
    max_per_transfer_minor INTEGER CHECK (max_per_transfer_minor IS NULL OR max_per_transfer_minor > 0),
    daily_limit_minor      INTEGER CHECK (daily_limit_minor IS NULL OR daily_limit_minor > 0),
    fee_handling           TEXT NOT NULL CHECK (fee_handling IN ('from_transfer', 'from_source')),
    status                 TEXT NOT NULL CHECK (status IN ('draft', 'active', 'paused', 'suspended')),
    priority               INTEGER NOT NULL,
    mandate_id             TEXT,
    mandate_expires_at     TEXT,
    position               INTEGER NOT NULL,
    deleted_at             TEXT,
    created_at             TEXT NOT NULL,
    updated_at             TEXT NOT NULL,
    CHECK (source_account_id <> destination_account_id),
    -- A rule can only run with a provider mandate (PRD §18.3).
    CHECK (status <> 'active' OR (mandate_id IS NOT NULL AND mandate_expires_at IS NOT NULL))
  ) STRICT;
  CREATE INDEX automation_rules_user ON automation_rules(user_id, position);

  CREATE TABLE automation_processed_events (
    user_id      TEXT NOT NULL REFERENCES users(id),
    event_id     TEXT NOT NULL,
    processed_at TEXT NOT NULL,
    PRIMARY KEY (user_id, event_id)
  ) STRICT;

  -- Kept when a rule is deleted (for reconciliation), so rule_id has no foreign key.
  CREATE TABLE automation_executions (
    id       TEXT PRIMARY KEY,
    user_id  TEXT NOT NULL REFERENCES users(id),
    rule_id  TEXT NOT NULL,
    event_id TEXT NOT NULL,
    at       TEXT NOT NULL,
    status   TEXT NOT NULL CHECK (status IN ('planned', 'skipped')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
    fee_minor    INTEGER NOT NULL CHECK (fee_minor >= 0),
    reason   TEXT CHECK (reason IS NULL OR reason IN ('nothing_to_send', 'below_minimum', 'daily_limit_reached', 'fee_exceeds_excess', 'mandate_expired')),
    CHECK ((status = 'planned') = (reason IS NULL))
  ) STRICT;
  CREATE INDEX automation_executions_user ON automation_executions(user_id, at);
  CREATE TRIGGER automation_executions_no_update BEFORE UPDATE ON automation_executions
  BEGIN SELECT RAISE(ABORT, 'automation executions are append-only'); END;
  CREATE TRIGGER automation_executions_no_delete BEFORE DELETE ON automation_executions
  BEGIN SELECT RAISE(ABORT, 'automation executions are append-only'); END;

  CREATE TABLE agent_profiles (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL UNIQUE REFERENCES users(id),
    cash_minor  INTEGER NOT NULL CHECK (cash_minor >= 0),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  ) STRICT;

  CREATE TABLE agent_networks (
    agent_id          TEXT NOT NULL REFERENCES agent_profiles(id),
    network           TEXT NOT NULL CHECK (network IN ('mtn', 'telecel', 'at')),
    float_minor       INTEGER NOT NULL CHECK (float_minor >= 0),
    commission_bps    INTEGER NOT NULL CHECK (commission_bps >= 0),
    commission_min_minor INTEGER NOT NULL CHECK (commission_min_minor >= 0),
    commission_max_minor INTEGER NOT NULL CHECK (commission_max_minor >= commission_min_minor),
    alert_threshold_minor INTEGER CHECK (alert_threshold_minor IS NULL OR alert_threshold_minor >= 0),
    PRIMARY KEY (agent_id, network)
  ) STRICT;

  CREATE TABLE agent_transactions (
    id                 TEXT PRIMARY KEY,
    agent_id           TEXT NOT NULL REFERENCES agent_profiles(id),
    kind               TEXT NOT NULL CHECK (kind IN ('cash_in', 'cash_out')),
    network            TEXT NOT NULL CHECK (network IN ('mtn', 'telecel', 'at')),
    amount_minor       INTEGER NOT NULL CHECK (amount_minor > 0),
    commission_minor   INTEGER NOT NULL CHECK (commission_minor >= 0),
    customer_phone_e164 TEXT NOT NULL CHECK (customer_phone_e164 GLOB '+233[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
    status             TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
    provider_reference TEXT UNIQUE,
    created_at         TEXT NOT NULL,
    settled_at         TEXT,
    position           INTEGER NOT NULL,
    CHECK ((status = 'pending') = (settled_at IS NULL))
  ) STRICT;
  CREATE INDEX agent_transactions_agent ON agent_transactions(agent_id, position);
  -- Confirmed and failed are final: only a pending transaction may change, and never its amount.
  CREATE TRIGGER agent_transactions_final BEFORE UPDATE ON agent_transactions
  WHEN OLD.status <> 'pending' OR NEW.amount_minor <> OLD.amount_minor OR NEW.kind <> OLD.kind
    OR NEW.network <> OLD.network OR NEW.customer_phone_e164 <> OLD.customer_phone_e164
  BEGIN SELECT RAISE(ABORT, 'agent transaction is final or its details are locked'); END;
  CREATE TRIGGER agent_transactions_no_delete BEFORE DELETE ON agent_transactions
  BEGIN SELECT RAISE(ABORT, 'agent transactions cannot be deleted'); END;

  CREATE TABLE agent_reconciliations (
    id          INTEGER PRIMARY KEY,
    agent_id    TEXT NOT NULL REFERENCES agent_profiles(id),
    at          TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('balanced', 'variance', 'incomplete')),
    result_json TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER agent_reconciliations_no_update BEFORE UPDATE ON agent_reconciliations
  BEGIN SELECT RAISE(ABORT, 'reconciliation records are append-only'); END;
  `,
  // 3: what the provider told us while preparing a payment
  `
  CREATE TABLE transaction_provider_context (
    transaction_id     TEXT PRIMARY KEY REFERENCES transactions(id),
    provider_id        TEXT NOT NULL,
    recipient_name     TEXT,
    recipient_network  TEXT,
    quote_id           TEXT,
    quote_expires_at   TEXT,
    authorisation_id   TEXT,
    updated_at         TEXT NOT NULL
  ) STRICT;
  `,
  // 4: compare idempotent retries with the original request, not the payment's current state
  `
  ALTER TABLE transactions ADD COLUMN idempotency_fingerprint TEXT;
  `,
  // 5: each planned automatic transfer becomes at most one payment
  `
  CREATE TABLE automation_transfers (
    execution_id   TEXT PRIMARY KEY REFERENCES automation_executions(id),
    user_id        TEXT NOT NULL REFERENCES users(id),
    transaction_id TEXT UNIQUE REFERENCES transactions(id),
    -- Why it was not sent, or why the provider refused it (null when it went through).
    reason         TEXT,
    created_at     TEXT NOT NULL,
    CHECK (transaction_id IS NOT NULL OR reason IS NOT NULL)
  ) STRICT;
  CREATE TRIGGER automation_transfers_keep_payment BEFORE UPDATE OF execution_id, user_id, transaction_id ON automation_transfers
  BEGIN SELECT RAISE(ABORT, 'a planned transfer keeps its payment'); END;
  CREATE TRIGGER automation_transfers_no_delete BEFORE DELETE ON automation_transfers
  BEGIN SELECT RAISE(ABORT, 'automatic transfer records are kept'); END;
  `,
  // 6: managing connected accounts (PRD ACC-001): your own names, connection status, a default account
  `
  ALTER TABLE financial_accounts ADD COLUMN nickname TEXT CHECK (nickname IS NULL OR length(nickname) BETWEEN 1 AND 30);
  -- When the provider's permission to read and pay from this account ends (null: no end date).
  ALTER TABLE financial_accounts ADD COLUMN consent_expires_at TEXT;
  -- Disconnected accounts are kept (with this time) so old payments still show where they came from.
  ALTER TABLE financial_accounts ADD COLUMN revoked_at TEXT;
  ALTER TABLE users ADD COLUMN default_account_id TEXT REFERENCES financial_accounts(id);
  -- Adding or reconnecting an account waits for the user to approve it with their provider.
  CREATE TABLE account_link_requests (
    id                   TEXT PRIMARY KEY,
    user_id              TEXT NOT NULL REFERENCES users(id),
    provider_id          TEXT NOT NULL,
    -- The provider's own approval request, and (once approved) the account it found.
    provider_link_id     TEXT NOT NULL,
    provider_account_ref TEXT,
    identifier_masked    TEXT NOT NULL,
    -- Set when this reconnects an account the user already has.
    account_id           TEXT REFERENCES financial_accounts(id),
    status               TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'declined', 'finished')),
    created_at           TEXT NOT NULL,
    expires_at           TEXT NOT NULL
  ) STRICT;
  `,
  // 7: app sign-in (prototype): phone + one-time code, then a session per device.
  // Only hashes of codes and session tokens are stored. These are app credentials,
  // never financial ones: payments are still approved on the provider's own prompt.
  `
  ALTER TABLE users ADD COLUMN phone_e164 TEXT;
  CREATE UNIQUE INDEX users_phone ON users(phone_e164) WHERE phone_e164 IS NOT NULL;
  CREATE TABLE sign_in_codes (
    phone_e164  TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL,
    sent_at     TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
  ) STRICT;
  CREATE TABLE sessions (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id),
    token_hash    TEXT NOT NULL UNIQUE,
    device_label  TEXT NOT NULL CHECK (length(device_label) BETWEEN 1 AND 60),
    created_at    TEXT NOT NULL,
    last_seen_at  TEXT NOT NULL,
    expires_at    TEXT NOT NULL,
    revoked_at    TEXT
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);
  `,
  // 8: saved billers (BILL-06). The full reference is kept so the user can pay
  // again; responses only ever show it masked.
  `
  CREATE TABLE saved_billers (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    biller_id   TEXT NOT NULL,
    reference   TEXT NOT NULL,
    nickname    TEXT CHECK (nickname IS NULL OR length(nickname) BETWEEN 1 AND 30),
    created_at  TEXT NOT NULL,
    UNIQUE (user_id, biller_id, reference)
  ) STRICT;
  `,
  // 9: receipts (TXN-07, §41). Issued once, when the provider confirmed success,
  // and never changed. body is the receipt as shown (masked numbers only).
  `
  CREATE TABLE transaction_receipts (
    seq             INTEGER PRIMARY KEY,
    number          TEXT NOT NULL UNIQUE,
    transaction_id  TEXT NOT NULL UNIQUE REFERENCES transactions(id),
    user_id         TEXT NOT NULL REFERENCES users(id),
    issued_at       TEXT NOT NULL,
    body            TEXT NOT NULL
  ) STRICT;
  `,
  // 10: problems the user reported about a payment (CASH-05 "report failed transactions").
  `
  CREATE TABLE support_tickets (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id),
    transaction_id  TEXT NOT NULL REFERENCES transactions(id),
    reason          TEXT NOT NULL CHECK (reason IN ('cash_not_given', 'money_not_arrived', 'charged_but_failed', 'wrong_amount', 'other')),
    note            TEXT CHECK (note IS NULL OR length(note) <= 300),
    status_at_report TEXT NOT NULL,
    created_at      TEXT NOT NULL
  ) STRICT;
  `,
  // 11: notifications (§41). The kind and a few facts; the app words them in the
  // user's language. dedupe_key makes a repeated event notify once.
  `
  CREATE TABLE notifications (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('payment_succeeded', 'payment_failed', 'payment_delayed', 'payment_reversed',
                  'money_received', 'rule_moved', 'rule_failed', 'rule_skipped', 'rule_suspended')),
    data        TEXT NOT NULL,
    dedupe_key  TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,
    read_at     TEXT
  ) STRICT;
  CREATE INDEX notifications_user ON notifications(user_id, created_at);
  `,
  // 12: bill reminders, one per saved biller, and the "bill_due" notification
  // kind (SQLite cannot change a CHECK, so notifications is rebuilt as it was plus the new kind).
  `
  CREATE TABLE bill_reminders (
    saved_biller_id  TEXT PRIMARY KEY REFERENCES saved_billers(id) ON DELETE CASCADE,
    user_id          TEXT NOT NULL REFERENCES users(id),
    due_day          INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 28),
    days_before      INTEGER NOT NULL CHECK (days_before IN (0, 1, 2, 3, 5, 7)),
    updated_at       TEXT NOT NULL
  ) STRICT;
  CREATE TABLE notifications_v12 (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('payment_succeeded', 'payment_failed', 'payment_delayed', 'payment_reversed',
                  'money_received', 'rule_moved', 'rule_failed', 'rule_skipped', 'rule_suspended', 'bill_due')),
    data        TEXT NOT NULL,
    dedupe_key  TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,
    read_at     TEXT
  ) STRICT;
  INSERT INTO notifications_v12 SELECT id, user_id, kind, data, dedupe_key, created_at, read_at FROM notifications;
  DROP TABLE notifications;
  ALTER TABLE notifications_v12 RENAME TO notifications;
  CREATE INDEX notifications_user ON notifications(user_id, created_at);
  `,
  // 13: business records (BIZ-001). One business per user for now. Records are
  // never edited or deleted: a wrong one is cancelled with a reason and kept.
  `
  CREATE TABLE businesses (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL UNIQUE REFERENCES users(id),
    name        TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
    trade       TEXT CHECK (trade IS NULL OR length(trade) <= 40),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  ) STRICT;
  CREATE TABLE business_entries (
    id           TEXT PRIMARY KEY,
    business_id  TEXT NOT NULL REFERENCES businesses(id),
    kind         TEXT NOT NULL CHECK (kind IN ('sale', 'expense')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    category     TEXT NOT NULL CHECK (
                   (kind = 'sale' AND category IN ('goods', 'services', 'other')) OR
                   (kind = 'expense' AND category IN ('stock', 'transport', 'rent', 'utilities', 'wages', 'airtime_data', 'fees', 'other'))),
    method       TEXT NOT NULL CHECK (method IN ('cash', 'momo', 'bank')),
    note         TEXT CHECK (note IS NULL OR length(note) <= 120),
    occurred_on  TEXT NOT NULL CHECK (occurred_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at   TEXT NOT NULL,
    voided_at    TEXT,
    void_reason  TEXT CHECK (void_reason IS NULL OR length(void_reason) BETWEEN 3 AND 120),
    position     INTEGER NOT NULL,
    CHECK ((voided_at IS NULL) = (void_reason IS NULL))
  ) STRICT;
  CREATE INDEX business_entries_business ON business_entries(business_id, occurred_on);
  -- Only cancelling is allowed, once, and nothing else about the record may change.
  CREATE TRIGGER business_entries_locked BEFORE UPDATE ON business_entries
  WHEN OLD.voided_at IS NOT NULL OR NEW.kind <> OLD.kind OR NEW.amount_minor <> OLD.amount_minor
    OR NEW.category <> OLD.category OR NEW.method <> OLD.method OR NEW.note IS NOT OLD.note
    OR NEW.occurred_on <> OLD.occurred_on OR NEW.created_at <> OLD.created_at OR NEW.business_id <> OLD.business_id
  BEGIN SELECT RAISE(ABORT, 'business records can only be cancelled, not changed'); END;
  CREATE TRIGGER business_entries_no_delete BEFORE DELETE ON business_entries
  BEGIN SELECT RAISE(ABORT, 'business records cannot be deleted'); END;
  `,
  // 14: customers, invoices and their items, and payments on invoices (BIZ-001 part 2).
  // A payment is a sale record linked to its invoice, with a receipt number.
  `
  CREATE TABLE business_customers (
    id           TEXT PRIMARY KEY,
    business_id  TEXT NOT NULL REFERENCES businesses(id),
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
    phone_e164   TEXT CHECK (phone_e164 IS NULL OR phone_e164 GLOB '+233[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
    created_at   TEXT NOT NULL
  ) STRICT;
  CREATE INDEX business_customers_business ON business_customers(business_id);

  CREATE TABLE business_invoices (
    id            TEXT PRIMARY KEY,
    business_id   TEXT NOT NULL REFERENCES businesses(id),
    number        INTEGER NOT NULL CHECK (number > 0),
    customer_id   TEXT NOT NULL REFERENCES business_customers(id),
    category      TEXT NOT NULL CHECK (category IN ('goods', 'services')),
    total_minor   INTEGER NOT NULL CHECK (total_minor > 0),
    issued_on     TEXT NOT NULL CHECK (issued_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    due_on        TEXT NOT NULL CHECK (due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    payment_note  TEXT CHECK (payment_note IS NULL OR length(payment_note) <= 120),
    created_at    TEXT NOT NULL,
    cancelled_at  TEXT,
    cancel_reason TEXT CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 3 AND 120),
    UNIQUE (business_id, number),
    CHECK (due_on >= issued_on),
    CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
  ) STRICT;
  CREATE TRIGGER business_invoices_locked BEFORE UPDATE ON business_invoices
  WHEN OLD.cancelled_at IS NOT NULL OR NEW.number <> OLD.number OR NEW.customer_id <> OLD.customer_id OR NEW.category <> OLD.category
    OR NEW.total_minor <> OLD.total_minor OR NEW.issued_on <> OLD.issued_on OR NEW.due_on <> OLD.due_on
    OR NEW.payment_note IS NOT OLD.payment_note OR NEW.business_id <> OLD.business_id OR NEW.created_at <> OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'invoices can only be cancelled, not changed'); END;
  CREATE TRIGGER business_invoices_no_delete BEFORE DELETE ON business_invoices
  BEGIN SELECT RAISE(ABORT, 'invoices cannot be deleted'); END;

  CREATE TABLE business_invoice_lines (
    invoice_id   TEXT NOT NULL REFERENCES business_invoices(id),
    position     INTEGER NOT NULL,
    description  TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 80),
    quantity     INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9999),
    unit_minor   INTEGER NOT NULL CHECK (unit_minor > 0),
    PRIMARY KEY (invoice_id, position)
  ) STRICT;
  CREATE TRIGGER business_invoice_lines_no_update BEFORE UPDATE ON business_invoice_lines
  BEGIN SELECT RAISE(ABORT, 'invoice items cannot be changed'); END;
  CREATE TRIGGER business_invoice_lines_no_delete BEFORE DELETE ON business_invoice_lines
  BEGIN SELECT RAISE(ABORT, 'invoice items cannot be deleted'); END;

  ALTER TABLE business_entries ADD COLUMN invoice_id TEXT REFERENCES business_invoices(id);
  ALTER TABLE business_entries ADD COLUMN receipt_number INTEGER CHECK (receipt_number IS NULL OR receipt_number > 0);
  CREATE UNIQUE INDEX business_receipt_numbers ON business_entries(business_id, receipt_number) WHERE receipt_number IS NOT NULL;
  CREATE INDEX business_entries_invoice ON business_entries(invoice_id) WHERE invoice_id IS NOT NULL;
  DROP TRIGGER business_entries_locked;
  CREATE TRIGGER business_entries_locked BEFORE UPDATE ON business_entries
  WHEN OLD.voided_at IS NOT NULL OR NEW.kind <> OLD.kind OR NEW.amount_minor <> OLD.amount_minor
    OR NEW.category <> OLD.category OR NEW.method <> OLD.method OR NEW.note IS NOT OLD.note
    OR NEW.occurred_on <> OLD.occurred_on OR NEW.created_at <> OLD.created_at OR NEW.business_id <> OLD.business_id
    OR NEW.invoice_id IS NOT OLD.invoice_id OR NEW.receipt_number IS NOT OLD.receipt_number
  BEGIN SELECT RAISE(ABORT, 'business records can only be cancelled, not changed'); END;
  `,
  // 15: personal or business use for each linked account (ACC-10, UNI-04).
  `
  ALTER TABLE financial_accounts ADD COLUMN purpose TEXT NOT NULL DEFAULT 'personal' CHECK (purpose IN ('personal', 'business'));
  `,
  // 16: staff who may record for a business, and who recorded each entry (BIZ-001 employee permissions).
  `
  CREATE TABLE business_members (
    id             TEXT PRIMARY KEY,
    business_id    TEXT NOT NULL REFERENCES businesses(id),
    name           TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
    phone_e164     TEXT NOT NULL CHECK (phone_e164 GLOB '+233[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
    role           TEXT NOT NULL CHECK (role IN ('clerk')),
    added_at       TEXT NOT NULL,
    removed_at     TEXT
  ) STRICT;
  CREATE INDEX business_members_business ON business_members(business_id);
  CREATE UNIQUE INDEX business_members_active_phone ON business_members(phone_e164) WHERE removed_at IS NULL;
  CREATE TRIGGER business_members_locked BEFORE UPDATE ON business_members
  WHEN OLD.removed_at IS NOT NULL OR NEW.name <> OLD.name OR NEW.phone_e164 <> OLD.phone_e164 OR NEW.role <> OLD.role
    OR NEW.business_id <> OLD.business_id OR NEW.added_at <> OLD.added_at
  BEGIN SELECT RAISE(ABORT, 'staff can only be removed, not changed'); END;
  CREATE TRIGGER business_members_no_delete BEFORE DELETE ON business_members
  BEGIN SELECT RAISE(ABORT, 'staff history cannot be deleted'); END;

  ALTER TABLE business_entries ADD COLUMN created_by TEXT REFERENCES business_members(id);
  DROP TRIGGER business_entries_locked;
  CREATE TRIGGER business_entries_locked BEFORE UPDATE ON business_entries
  WHEN OLD.voided_at IS NOT NULL OR NEW.kind <> OLD.kind OR NEW.amount_minor <> OLD.amount_minor
    OR NEW.category <> OLD.category OR NEW.method <> OLD.method OR NEW.note IS NOT OLD.note
    OR NEW.occurred_on <> OLD.occurred_on OR NEW.created_at <> OLD.created_at OR NEW.business_id <> OLD.business_id
    OR NEW.invoice_id IS NOT OLD.invoice_id OR NEW.receipt_number IS NOT OLD.receipt_number
    OR NEW.created_by IS NOT OLD.created_by
  BEGIN SELECT RAISE(ABORT, 'business records can only be cancelled, not changed'); END;
  `,
  // 17: account statement lines (money received, and DEMO history) and the user's
  // category corrections, for Insights (INS-001). Statement lines are never changed.
  `
  CREATE TABLE statement_lines (
    id             TEXT PRIMARY KEY,
    user_id        TEXT NOT NULL REFERENCES users(id),
    account_id     TEXT NOT NULL REFERENCES financial_accounts(id),
    at             TEXT NOT NULL,
    direction      TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
    fee_minor      INTEGER NOT NULL CHECK (fee_minor >= 0),
    counterparty   TEXT CHECK (counterparty IS NULL OR length(counterparty) BETWEEN 1 AND 80),
    kind           TEXT NOT NULL CHECK (kind IN ('send', 'bank_transfer', 'own_transfer', 'bill', 'airtime_data', 'cash_out', 'cash_in', 'received')),
    bill_category  TEXT,
    status         TEXT NOT NULL CHECK (status IN ('done', 'pending', 'failed')),
    suggested      TEXT,
    demo           INTEGER NOT NULL CHECK (demo IN (0, 1)),
    source         TEXT NOT NULL CHECK (source IN ('demo', 'incoming'))
  ) STRICT;
  CREATE INDEX statement_lines_user ON statement_lines(user_id, at);
  CREATE TRIGGER statement_lines_no_update BEFORE UPDATE ON statement_lines
  BEGIN SELECT RAISE(ABORT, 'statement lines cannot be changed'); END;
  CREATE TRIGGER statement_lines_no_delete BEFORE DELETE ON statement_lines
  BEGIN SELECT RAISE(ABORT, 'statement lines cannot be deleted'); END;

  CREATE TABLE insight_corrections (
    user_id      TEXT NOT NULL REFERENCES users(id),
    movement_id  TEXT NOT NULL,
    category     TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    PRIMARY KEY (user_id, movement_id)
  ) STRICT;
  `,
  // 18: FRAUD-001. Risk checks on payments (incident records) and the user's scam reports.
  `
  CREATE TABLE risk_assessments (
    id               INTEGER PRIMARY KEY,
    transaction_id   TEXT NOT NULL REFERENCES transactions(id),
    user_id          TEXT NOT NULL REFERENCES users(id),
    level            TEXT NOT NULL CHECK (level IN ('none', 'caution', 'high')),
    signals_json     TEXT NOT NULL,
    assessed_at      TEXT NOT NULL,
    acknowledged_at  TEXT
  ) STRICT;
  CREATE INDEX risk_assessments_user ON risk_assessments(user_id, assessed_at);
  CREATE INDEX risk_assessments_tx ON risk_assessments(transaction_id, id);
  -- Each check is a record (a changed amount gets a new one): only the acknowledgement may be added, once.
  CREATE TRIGGER risk_assessments_locked BEFORE UPDATE ON risk_assessments
  WHEN NEW.level IS NOT OLD.level OR NEW.signals_json IS NOT OLD.signals_json OR NEW.assessed_at IS NOT OLD.assessed_at
    OR NEW.user_id IS NOT OLD.user_id OR NEW.transaction_id IS NOT OLD.transaction_id OR OLD.acknowledged_at IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'risk assessments cannot be changed'); END;
  CREATE TRIGGER risk_assessments_no_delete BEFORE DELETE ON risk_assessments
  BEGIN SELECT RAISE(ABORT, 'risk assessments cannot be deleted'); END;

  CREATE TABLE fraud_reports (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id),
    transaction_id  TEXT REFERENCES transactions(id),
    reason          TEXT NOT NULL CHECK (reason IN ('scam_warning', 'pressured', 'unknown_person', 'other')),
    created_at      TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed'))
  ) STRICT;
  CREATE INDEX fraud_reports_user ON fraud_reports(user_id, created_at);
  CREATE TRIGGER fraud_reports_no_delete BEFORE DELETE ON fraud_reports
  BEGIN SELECT RAISE(ABORT, 'fraud reports cannot be deleted'); END;
  `,
  // 19: FRAUD-001 part 2. Security records (wrong sign-in codes, sign-ins), pauses on
  // sending money, a queue for authorised review, reports from the Safety screen and
  // by voice (and "someone else is using my account"), and two notification kinds.
  // All are records: nothing is deleted; a pause is only ever lifted, a flag only reviewed.
  `
  CREATE TABLE security_events (
    id          INTEGER PRIMARY KEY,
    phone_e164  TEXT NOT NULL,
    user_id     TEXT REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('code_wrong', 'signed_in')),
    session_id  TEXT,
    at          TEXT NOT NULL
  ) STRICT;
  CREATE INDEX security_events_phone ON security_events(phone_e164, at);
  CREATE TRIGGER security_events_no_update BEFORE UPDATE ON security_events
  BEGIN SELECT RAISE(ABORT, 'security events cannot be changed'); END;
  CREATE TRIGGER security_events_no_delete BEFORE DELETE ON security_events
  BEGIN SELECT RAISE(ABORT, 'security events cannot be deleted'); END;

  CREATE TABLE sending_pauses (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('self', 'automatic')),
    reason      TEXT NOT NULL CHECK (reason IN ('user_request', 'repeated_declines')),
    started_at  TEXT NOT NULL,
    ends_at     TEXT,
    lifted_at   TEXT,
    lifted_by   TEXT CHECK (lifted_by IN ('user', 'review')),
    CHECK ((lifted_at IS NULL) = (lifted_by IS NULL))
  ) STRICT;
  CREATE INDEX sending_pauses_user ON sending_pauses(user_id, started_at);
  CREATE TRIGGER sending_pauses_locked BEFORE UPDATE ON sending_pauses
  WHEN OLD.lifted_at IS NOT NULL OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.kind IS NOT OLD.kind
    OR NEW.reason IS NOT OLD.reason OR NEW.started_at IS NOT OLD.started_at OR NEW.ends_at IS NOT OLD.ends_at
  BEGIN SELECT RAISE(ABORT, 'a pause can only be lifted, once'); END;
  CREATE TRIGGER sending_pauses_no_delete BEFORE DELETE ON sending_pauses
  BEGIN SELECT RAISE(ABORT, 'pauses cannot be deleted'); END;

  CREATE TABLE review_flags (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id),
    kind         TEXT NOT NULL CHECK (kind IN ('fraud_report', 'automatic_pause', 'high_risk_payment')),
    subject_id   TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    reviewed_at  TEXT,
    outcome      TEXT CHECK (outcome IN ('no_action', 'contacted_user', 'pause_lifted', 'escalated')),
    UNIQUE (kind, subject_id),
    CHECK ((reviewed_at IS NULL) = (outcome IS NULL))
  ) STRICT;
  CREATE INDEX review_flags_open ON review_flags(reviewed_at, created_at);
  CREATE TRIGGER review_flags_locked BEFORE UPDATE ON review_flags
  WHEN OLD.reviewed_at IS NOT NULL OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.kind IS NOT OLD.kind
    OR NEW.subject_id IS NOT OLD.subject_id OR NEW.created_at IS NOT OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'a flag can only be reviewed, once'); END;
  CREATE TRIGGER review_flags_no_delete BEFORE DELETE ON review_flags
  BEGIN SELECT RAISE(ABORT, 'review flags cannot be deleted'); END;

  CREATE TABLE fraud_reports_v19 (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id),
    transaction_id  TEXT REFERENCES transactions(id),
    reason          TEXT NOT NULL CHECK (reason IN ('scam_warning', 'pressured', 'unknown_person', 'account_misuse', 'other')),
    channel         TEXT NOT NULL DEFAULT 'payment' CHECK (channel IN ('payment', 'safety_screen')),
    created_at      TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed'))
  ) STRICT;
  INSERT INTO fraud_reports_v19 (id, user_id, transaction_id, reason, created_at, status)
    SELECT id, user_id, transaction_id, reason, created_at, status FROM fraud_reports;
  DROP TABLE fraud_reports;
  ALTER TABLE fraud_reports_v19 RENAME TO fraud_reports;
  CREATE INDEX fraud_reports_user ON fraud_reports(user_id, created_at);
  CREATE TRIGGER fraud_reports_no_delete BEFORE DELETE ON fraud_reports
  BEGIN SELECT RAISE(ABORT, 'fraud reports cannot be deleted'); END;
  -- Every report waits for authorised review (reports made before this migration too).
  INSERT INTO review_flags (id, user_id, kind, subject_id, created_at)
    SELECT 'RF-' || id, user_id, 'fraud_report', id, created_at FROM fraud_reports;

  CREATE TABLE notifications_v19 (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('payment_succeeded', 'payment_failed', 'payment_delayed', 'payment_reversed',
                  'money_received', 'rule_moved', 'rule_failed', 'rule_skipped', 'rule_suspended', 'bill_due',
                  'security_sign_in', 'security_paused')),
    data        TEXT NOT NULL,
    dedupe_key  TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,
    read_at     TEXT
  ) STRICT;
  INSERT INTO notifications_v19 SELECT id, user_id, kind, data, dedupe_key, created_at, read_at FROM notifications;
  DROP TABLE notifications;
  ALTER TABLE notifications_v19 RENAME TO notifications;
  CREATE INDEX notifications_user ON notifications(user_id, created_at);
  `,
  // 20: ADMIN-001 staff access. Staff are separate from customers: their own sign-in
  // (codes and sessions stored as hashes), a role each, and an append-only audit
  // trail of everything staff look at or decide.
  `
  CREATE TABLE staff (
    id           TEXT PRIMARY KEY,
    email        TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 120),
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    role         TEXT NOT NULL CHECK (role IN (${STAFF_ROLES.map((r) => `'${r}'`).join(", ")})),
    created_at   TEXT NOT NULL,
    disabled_at  TEXT
  ) STRICT;
  CREATE TRIGGER staff_no_delete BEFORE DELETE ON staff
  BEGIN SELECT RAISE(ABORT, 'staff records cannot be deleted'); END;

  CREATE TABLE staff_codes (
    email       TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL,
    sent_at     TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
  ) STRICT;

  CREATE TABLE staff_sessions (
    id          TEXT PRIMARY KEY,
    staff_id    TEXT NOT NULL REFERENCES staff(id),
    token_hash  TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    revoked_at  TEXT
  ) STRICT;

  CREATE TABLE admin_audit (
    id          INTEGER PRIMARY KEY,
    staff_id    TEXT REFERENCES staff(id),
    action      TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 60),
    outcome     TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'failed')),
    subject_id  TEXT,
    user_id     TEXT REFERENCES users(id),
    detail      TEXT NOT NULL DEFAULT '{}',
    at          TEXT NOT NULL
  ) STRICT;
  CREATE INDEX admin_audit_at ON admin_audit(at);
  CREATE INDEX admin_audit_user ON admin_audit(user_id, at);
  CREATE TRIGGER admin_audit_no_update BEFORE UPDATE ON admin_audit
  BEGIN SELECT RAISE(ABORT, 'the audit trail cannot be changed'); END;
  CREATE TRIGGER admin_audit_no_delete BEFORE DELETE ON admin_audit
  BEGIN SELECT RAISE(ABORT, 'the audit trail cannot be deleted'); END;
  `,
  // 21: ADMIN-001 part 3a. Support cases get a status, an owner and an outcome; staff
  // notes are append-only. The assistant's results are counted (never the words said).
  `
  ALTER TABLE support_tickets ADD COLUMN status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting_on_provider', 'resolved'));
  ALTER TABLE support_tickets ADD COLUMN assigned_to TEXT REFERENCES staff(id);
  ALTER TABLE support_tickets ADD COLUMN resolution TEXT
    CHECK (resolution IS NULL OR resolution IN ('provider_confirmed_success', 'provider_reversed', 'agent_resolved', 'customer_error', 'no_fault_found', 'referred_to_provider'));
  ALTER TABLE support_tickets ADD COLUMN resolved_at TEXT;
  CREATE TRIGGER support_tickets_resolved BEFORE UPDATE ON support_tickets
  WHEN OLD.status = 'resolved' OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.transaction_id IS NOT OLD.transaction_id
    OR NEW.reason IS NOT OLD.reason OR NEW.note IS NOT OLD.note OR NEW.created_at IS NOT OLD.created_at
    OR (NEW.status = 'resolved') <> (NEW.resolution IS NOT NULL AND NEW.resolved_at IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'a case keeps its details, and a resolved case is closed'); END;
  CREATE TRIGGER support_tickets_no_delete BEFORE DELETE ON support_tickets
  BEGIN SELECT RAISE(ABORT, 'support cases cannot be deleted'); END;

  CREATE TABLE ticket_notes (
    id         INTEGER PRIMARY KEY,
    ticket_id  TEXT NOT NULL REFERENCES support_tickets(id),
    staff_id   TEXT NOT NULL REFERENCES staff(id),
    kind       TEXT NOT NULL CHECK (kind IN ('note', 'status', 'assigned', 'resolved')),
    body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
    at         TEXT NOT NULL
  ) STRICT;
  CREATE INDEX ticket_notes_ticket ON ticket_notes(ticket_id, id);
  CREATE TRIGGER ticket_notes_no_update BEFORE UPDATE ON ticket_notes
  BEGIN SELECT RAISE(ABORT, 'case notes cannot be changed'); END;
  CREATE TRIGGER ticket_notes_no_delete BEFORE DELETE ON ticket_notes
  BEGIN SELECT RAISE(ABORT, 'case notes cannot be deleted'); END;

  -- What the text assistant made of each request: the outcome and the kinds of request,
  -- never the words. For language and AI monitoring.
  CREATE TABLE assistant_events (
    id           INTEGER PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id),
    language     TEXT NOT NULL CHECK (language IN ('en', 'tw')),
    interpreter  TEXT NOT NULL CHECK (length(interpreter) BETWEEN 1 AND 30),
    outcome      TEXT NOT NULL CHECK (outcome IN ('understood', 'unclear', 'declined', 'too_many', 'busy', 'unavailable', 'rate_limited')),
    intents      TEXT NOT NULL DEFAULT '[]',
    at           TEXT NOT NULL
  ) STRICT;
  CREATE INDEX assistant_events_at ON assistant_events(at);
  `,
  // 22: ADMIN-001 part 3b. Feature switches (with an append-only history), service
  // notices (a second staff member publishes), the compliance register, and staff changes.
  `
  CREATE TABLE feature_flags (
    key         TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 40),
    enabled     INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_by  TEXT NOT NULL REFERENCES staff(id),
    updated_at  TEXT NOT NULL
  ) STRICT;
  CREATE TABLE feature_flag_changes (
    id        INTEGER PRIMARY KEY,
    key       TEXT NOT NULL,
    enabled   INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    reason    TEXT NOT NULL CHECK (length(reason) BETWEEN 5 AND 500),
    staff_id  TEXT NOT NULL REFERENCES staff(id),
    at        TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER feature_flag_changes_no_update BEFORE UPDATE ON feature_flag_changes
  BEGIN SELECT RAISE(ABORT, 'switch history cannot be changed'); END;
  CREATE TRIGGER feature_flag_changes_no_delete BEFORE DELETE ON feature_flag_changes
  BEGIN SELECT RAISE(ABORT, 'switch history cannot be deleted'); END;

  CREATE TABLE service_notices (
    id            TEXT PRIMARY KEY,
    title_en      TEXT NOT NULL CHECK (length(title_en) BETWEEN 3 AND 80),
    body_en       TEXT NOT NULL CHECK (length(body_en) BETWEEN 10 AND 400),
    title_tw      TEXT CHECK (title_tw IS NULL OR length(title_tw) BETWEEN 3 AND 80),
    body_tw       TEXT CHECK (body_tw IS NULL OR length(body_tw) BETWEEN 10 AND 400),
    provider_id   TEXT,
    days          INTEGER NOT NULL CHECK (days BETWEEN 1 AND 14),
    created_by    TEXT NOT NULL REFERENCES staff(id),
    created_at    TEXT NOT NULL,
    published_by  TEXT REFERENCES staff(id),
    published_at  TEXT,
    expires_at    TEXT,
    withdrawn_by  TEXT REFERENCES staff(id),
    withdrawn_at  TEXT,
    CHECK ((title_tw IS NULL) = (body_tw IS NULL)),
    -- Four eyes: whoever wrote a notice can't be the one who publishes it.
    CHECK (published_by IS NULL OR published_by <> created_by),
    CHECK ((published_by IS NULL) = (published_at IS NULL) AND (published_at IS NULL) = (expires_at IS NULL)),
    CHECK ((withdrawn_by IS NULL) = (withdrawn_at IS NULL))
  ) STRICT;
  CREATE TRIGGER service_notices_locked BEFORE UPDATE ON service_notices
  WHEN OLD.withdrawn_at IS NOT NULL
    OR (OLD.published_at IS NOT NULL AND (NEW.published_at IS NOT OLD.published_at OR NEW.published_by IS NOT OLD.published_by OR NEW.expires_at IS NOT OLD.expires_at))
    OR (OLD.published_at IS NOT NULL OR NEW.published_at IS NOT NULL) AND (NEW.title_en IS NOT OLD.title_en OR NEW.body_en IS NOT OLD.body_en
      OR NEW.title_tw IS NOT OLD.title_tw OR NEW.body_tw IS NOT OLD.body_tw OR NEW.provider_id IS NOT OLD.provider_id OR NEW.days IS NOT OLD.days)
    OR NEW.id IS NOT OLD.id OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'a published notice keeps its words, and a withdrawn notice is closed'); END;
  CREATE TRIGGER service_notices_no_delete BEFORE DELETE ON service_notices
  BEGIN SELECT RAISE(ABORT, 'notices cannot be deleted'); END;

  CREATE TABLE compliance_items (
    key         TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 40),
    status      TEXT NOT NULL CHECK (status IN ('not_started', 'in_progress', 'waiting_on_advice', 'documented')),
    note        TEXT NOT NULL CHECK (length(note) BETWEEN 5 AND 1000),
    updated_by  TEXT NOT NULL REFERENCES staff(id),
    updated_at  TEXT NOT NULL
  ) STRICT;
  CREATE TABLE compliance_item_history (
    id        INTEGER PRIMARY KEY,
    key       TEXT NOT NULL,
    status    TEXT NOT NULL,
    note      TEXT NOT NULL,
    staff_id  TEXT NOT NULL REFERENCES staff(id),
    at        TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER compliance_item_history_no_update BEFORE UPDATE ON compliance_item_history
  BEGIN SELECT RAISE(ABORT, 'compliance history cannot be changed'); END;
  CREATE TRIGGER compliance_item_history_no_delete BEFORE DELETE ON compliance_item_history
  BEGIN SELECT RAISE(ABORT, 'compliance history cannot be deleted'); END;

  -- Staff records are never deleted; who changed a role or access, and why.
  CREATE TABLE staff_changes (
    id         INTEGER PRIMARY KEY,
    staff_id   TEXT NOT NULL REFERENCES staff(id),
    change     TEXT NOT NULL CHECK (change IN ('added', 'role', 'disabled', 'enabled')),
    detail     TEXT NOT NULL,
    reason     TEXT NOT NULL CHECK (length(reason) BETWEEN 5 AND 500),
    by_staff   TEXT NOT NULL REFERENCES staff(id),
    at         TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER staff_changes_no_update BEFORE UPDATE ON staff_changes
  BEGIN SELECT RAISE(ABORT, 'staff history cannot be changed'); END;
  CREATE TRIGGER staff_changes_no_delete BEFORE DELETE ON staff_changes
  BEGIN SELECT RAISE(ABORT, 'staff history cannot be deleted'); END;
  `,
  // 23. Security review: every sign-in code sent, so one number can't be sent codes
  // without limit (once codes go by SMS, each one costs money and can be abused).
  `
  CREATE TABLE sign_in_code_sends (
    id          INTEGER PRIMARY KEY,
    phone_e164  TEXT NOT NULL,
    at          TEXT NOT NULL
  ) STRICT;
  CREATE INDEX sign_in_code_sends_phone ON sign_in_code_sends(phone_e164, at);
  `,
  // 24. MTN MoMo payments in progress, so a payment approved just before a server restart
  // can still be paid out (or refunded) afterwards. References only: no PIN or secret.
  `
  CREATE TABLE momo_payments (
    transaction_id TEXT PRIMARY KEY,
    payout_ref     TEXT NOT NULL UNIQUE,
    payment_json   TEXT NOT NULL,
    created_at     TEXT NOT NULL
  ) STRICT;
  `,
  // 25. "Approve each time" automation, for providers with no standing approvals (MTN MoMo
  // here): an active rule needs a mandate, or approval = 'each_time' (each transfer waits for
  // the user's confirmation and the provider's prompt). A new notice says a transfer is ready.
  // SQLite cannot change a CHECK, so both tables are rebuilt (nothing references either).
  `
  CREATE TABLE automation_rules_v25 (
    id                     TEXT PRIMARY KEY,
    user_id                TEXT NOT NULL REFERENCES users(id),
    kind                   TEXT NOT NULL CHECK (kind = 'balance_cap'),
    name                   TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    source_account_id      TEXT NOT NULL REFERENCES financial_accounts(id),
    destination_account_id TEXT NOT NULL REFERENCES financial_accounts(id),
    max_balance_minor      INTEGER NOT NULL CHECK (max_balance_minor >= 0),
    min_transfer_minor     INTEGER NOT NULL CHECK (min_transfer_minor >= 0),
    max_per_transfer_minor INTEGER CHECK (max_per_transfer_minor IS NULL OR max_per_transfer_minor > 0),
    daily_limit_minor      INTEGER CHECK (daily_limit_minor IS NULL OR daily_limit_minor > 0),
    fee_handling           TEXT NOT NULL CHECK (fee_handling IN ('from_transfer', 'from_source')),
    status                 TEXT NOT NULL CHECK (status IN ('draft', 'active', 'paused', 'suspended')),
    priority               INTEGER NOT NULL,
    mandate_id             TEXT,
    mandate_expires_at     TEXT,
    approval               TEXT NOT NULL DEFAULT 'standing' CHECK (approval IN ('standing', 'each_time')),
    position               INTEGER NOT NULL,
    deleted_at             TEXT,
    created_at             TEXT NOT NULL,
    updated_at             TEXT NOT NULL,
    CHECK (source_account_id <> destination_account_id),
    -- An active rule runs under a provider mandate, or asks the user each time (PRD §18.3).
    CHECK (status <> 'active' OR (mandate_expires_at IS NOT NULL AND (mandate_id IS NOT NULL OR approval = 'each_time'))),
    -- "Each time" never carries a mandate: nothing may move money without the user's approval.
    CHECK (approval <> 'each_time' OR mandate_id IS NULL)
  ) STRICT;
  INSERT INTO automation_rules_v25 (id, user_id, kind, name, source_account_id, destination_account_id, max_balance_minor, min_transfer_minor,
      max_per_transfer_minor, daily_limit_minor, fee_handling, status, priority, mandate_id, mandate_expires_at, position, deleted_at, created_at, updated_at)
    SELECT id, user_id, kind, name, source_account_id, destination_account_id, max_balance_minor, min_transfer_minor,
      max_per_transfer_minor, daily_limit_minor, fee_handling, status, priority, mandate_id, mandate_expires_at, position, deleted_at, created_at, updated_at
    FROM automation_rules;
  DROP TABLE automation_rules;
  ALTER TABLE automation_rules_v25 RENAME TO automation_rules;
  CREATE INDEX automation_rules_user ON automation_rules(user_id, position);

  CREATE TABLE notifications_v25 (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN ('payment_succeeded', 'payment_failed', 'payment_delayed', 'payment_reversed',
                  'money_received', 'rule_moved', 'rule_failed', 'rule_skipped', 'rule_suspended', 'bill_due',
                  'security_sign_in', 'security_paused', 'rule_ready')),
    data        TEXT NOT NULL,
    dedupe_key  TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,
    read_at     TEXT
  ) STRICT;
  INSERT INTO notifications_v25 SELECT id, user_id, kind, data, dedupe_key, created_at, read_at FROM notifications;
  DROP TABLE notifications;
  ALTER TABLE notifications_v25 RENAME TO notifications;
  CREATE INDEX notifications_user ON notifications(user_id, created_at);
  `,
  // 26. Web push (decision 7): phones that asked for alerts while the app is closed. The keys
  // are the browser's public encryption keys for this subscription (not secrets of the user).
  // hide_amounts and language follow the app's settings, so a lock-screen alert respects them.
  // server_keys holds this server's own push identity (VAPID) when none is set in the environment.
  `
  CREATE TABLE push_subscriptions (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id),
    endpoint      TEXT NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' OR endpoint LIKE 'http://127.0.0.1%' OR endpoint LIKE 'http://localhost%'),
    p256dh        TEXT NOT NULL,
    auth          TEXT NOT NULL,
    language      TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'tw')),
    hide_amounts  INTEGER NOT NULL DEFAULT 0 CHECK (hide_amounts IN (0, 1)),
    created_at    TEXT NOT NULL
  ) STRICT;
  CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
  CREATE TABLE server_keys (
    name        TEXT PRIMARY KEY,
    public_key  TEXT NOT NULL,
    private_key TEXT NOT NULL,
    created_at  TEXT NOT NULL
  ) STRICT;
  `,
  // 27. Account closure (decision 12, docs/RETENTION.md). A closed account keeps its records for
  // 5 years, so its phone number stays on it; the number may open a new account, so it is
  // unique only among open accounts.
  `
  ALTER TABLE users ADD COLUMN closed_at TEXT;
  DROP INDEX users_phone;
  CREATE UNIQUE INDEX users_phone ON users(phone_e164) WHERE phone_e164 IS NOT NULL AND closed_at IS NULL;
  -- Statement lines still can't be deleted, except DEMO lines of a closed account. Money
  -- received ('incoming') is a payment record and is kept with the others.
  DROP TRIGGER statement_lines_no_delete;
  CREATE TRIGGER statement_lines_no_delete BEFORE DELETE ON statement_lines
  WHEN NOT (OLD.source = 'demo' AND (SELECT closed_at FROM users WHERE id = OLD.user_id) IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'statement lines cannot be deleted'); END;
  `,
  // 28. Pricing (decision 11): free during the pilot, measuring which feature areas people use.
  // Counts only: no amounts, names or words. Deleted after 12 months (docs/RETENTION.md).
  `
  CREATE TABLE feature_use (
    user_id  TEXT NOT NULL REFERENCES users(id),
    day      TEXT NOT NULL,
    area     TEXT NOT NULL,
    count    INTEGER NOT NULL DEFAULT 1 CHECK (count >= 1),
    PRIMARY KEY (user_id, day, area)
  ) STRICT;
  CREATE INDEX feature_use_day ON feature_use(day);
  `,
  // 29. Push subscriptions unused for 90 days are deleted (docs/RETENTION.md). The app
  // re-registers its phone each time it opens, which updates last_seen_at.
  `
  ALTER TABLE push_subscriptions ADD COLUMN last_seen_at TEXT;
  UPDATE push_subscriptions SET last_seen_at = created_at;
  `,
  // 30. Hubtel payments in progress (collect, then pay out; docs/HUBTEL.md). Each step's
  // ClientReference is unique, so a step can never be sent twice under a new reference.
  // needs_review: Hubtel took the sender's money but the payout didn't go out (or its result
  // is unclear); the team returns or completes it by hand. Callbacks are kept as received
  // (they aren't signed: decisions use Hubtel's status checks). No PIN, key or secret here.
  `
  CREATE TABLE hubtel_payments (
    transaction_id TEXT PRIMARY KEY,
    collect_ref    TEXT NOT NULL UNIQUE,
    payout_ref     TEXT NOT NULL UNIQUE,
    payment_json   TEXT NOT NULL,
    needs_review   TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  ) STRICT;
  CREATE INDEX hubtel_payments_review ON hubtel_payments(needs_review) WHERE needs_review IS NOT NULL;
  CREATE TABLE hubtel_callbacks (
    id               INTEGER PRIMARY KEY,
    kind             TEXT NOT NULL CHECK (kind IN ('receive', 'send')),
    client_reference TEXT,
    response_code    TEXT,
    source_ip        TEXT,
    body             TEXT NOT NULL,
    received_at      TEXT NOT NULL
  ) STRICT;
  CREATE INDEX hubtel_callbacks_ref ON hubtel_callbacks(client_reference);
  `,
  // 33: the user's reference for a payment ("Buy food"), sent to the provider as its payment note.
  `
  ALTER TABLE transactions ADD COLUMN note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 40);
  `,
  // 34: texts waiting for the owner's own SMS phone (vf-sms-gateway). The phone collects them and
  // reports sent or failed. The text (a sign-in code) is wiped as soon as it is done or expired.
  `
  CREATE TABLE sms_gateway_outbox (
    id          TEXT PRIMARY KEY,
    to_e164     TEXT NOT NULL,
    text        TEXT,
    status      TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'sent', 'failed', 'expired')),
    error       TEXT,
    created_at  TEXT NOT NULL,
    claimed_at  TEXT,
    done_at     TEXT
  ) STRICT;
  CREATE INDEX sms_gateway_outbox_status ON sms_gateway_outbox(status, created_at);
  CREATE TABLE sms_gateway_phone (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    last_seen_at  TEXT NOT NULL,
    app_version   TEXT
  ) STRICT;
  `,
  // 35: money reminders ("remind me to send Ama 50 every Friday"). The reminder only notifies; the
  // person confirms and approves the payment themselves. Ghana time is UTC, so times are UTC.
  `
  CREATE TABLE money_reminders (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request     TEXT NOT NULL CHECK (length(request) BETWEEN 1 AND 160),
    kind        TEXT NOT NULL CHECK (kind IN ('daily', 'weekly', 'monthly')),
    day         INTEGER,
    hour        INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
    minute      INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 59),
    language    TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'tw')),
    next_at     TEXT NOT NULL,
    last_sent_at TEXT,
    created_at  TEXT NOT NULL
  ) STRICT;
  CREATE INDEX money_reminders_due ON money_reminders(next_at);
  CREATE INDEX money_reminders_user ON money_reminders(user_id);
  `,
  // 36: payments made through the person's own network or bank menu (USSD) before a payment
  // partner: what they asked for, and how it ended, from the network's own message (Android app)
  // or from the person ("it went through"). Never a PIN; the network's message is capped.
  `
  CREATE TABLE menu_activity (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('send', 'bill', 'bank_send', 'loan', 'data', 'cash_out', 'cash_in')),
    provider     TEXT NOT NULL CHECK (length(provider) BETWEEN 1 AND 40),
    code         TEXT NOT NULL CHECK (length(code) BETWEEN 2 AND 20),
    amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor > 0),
    counterparty TEXT CHECK (counterparty IS NULL OR length(counterparty) <= 60),
    reference    TEXT CHECK (reference IS NULL OR length(reference) <= 40),
    status       TEXT NOT NULL CHECK (status IN ('started', 'successful', 'failed', 'unknown')),
    status_by    TEXT CHECK (status_by IS NULL OR status_by IN ('network', 'person')),
    network_text TEXT CHECK (network_text IS NULL OR length(network_text) <= 300),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  ) STRICT;
  CREATE INDEX menu_activity_user ON menu_activity(user_id, created_at);
  `,
  // 37: one-off money reminders ("remind me to pay ECG tomorrow"): kind 'once' on a date; sent
  // once, then removed. The table is rebuilt to widen its kind check.
  `
  CREATE TABLE money_reminders_v37 (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request      TEXT NOT NULL CHECK (length(request) BETWEEN 1 AND 160),
    kind         TEXT NOT NULL CHECK (kind IN ('daily', 'weekly', 'monthly', 'once')),
    day          INTEGER,
    on_date      TEXT CHECK (on_date IS NULL OR on_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    hour         INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
    minute       INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 59),
    language     TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'tw')),
    next_at      TEXT NOT NULL,
    last_sent_at TEXT,
    created_at   TEXT NOT NULL
  ) STRICT;
  INSERT INTO money_reminders_v37 (id, user_id, request, kind, day, on_date, hour, minute, language, next_at, last_sent_at, created_at)
    SELECT id, user_id, request, kind, day, NULL, hour, minute, language, next_at, last_sent_at, created_at FROM money_reminders;
  DROP TABLE money_reminders;
  ALTER TABLE money_reminders_v37 RENAME TO money_reminders;
  CREATE INDEX money_reminders_due ON money_reminders(next_at);
  CREATE INDEX money_reminders_user ON money_reminders(user_id);
  `,
  // 38: spending limits the person sets ("never more than GH₵500 a day"). Checked before every
  // payment is confirmed, against what they spent through their menus (menu_activity).
  `
  CREATE TABLE spend_limits (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    period     TEXT NOT NULL CHECK (period IN ('day', 'week', 'month')),
    max_minor  INTEGER NOT NULL CHECK (max_minor > 0 AND max_minor <= 100000000),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, period)
  ) STRICT;
  `,
  // 39: airtime bought through the person's own MoMo menu is recorded too. The table is rebuilt
  // to widen its kind check.
  `
  CREATE TABLE menu_activity_v39 (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('send', 'bill', 'bank_send', 'loan', 'data', 'cash_out', 'cash_in', 'airtime')),
    provider     TEXT NOT NULL CHECK (length(provider) BETWEEN 1 AND 40),
    code         TEXT NOT NULL CHECK (length(code) BETWEEN 2 AND 20),
    amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor > 0),
    counterparty TEXT CHECK (counterparty IS NULL OR length(counterparty) <= 60),
    reference    TEXT CHECK (reference IS NULL OR length(reference) <= 40),
    status       TEXT NOT NULL CHECK (status IN ('started', 'successful', 'failed', 'unknown')),
    status_by    TEXT CHECK (status_by IS NULL OR status_by IN ('network', 'person')),
    network_text TEXT CHECK (network_text IS NULL OR length(network_text) <= 300),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  ) STRICT;
  INSERT INTO menu_activity_v39 SELECT id, user_id, kind, provider, code, amount_minor, counterparty, reference, status, status_by, network_text, created_at, updated_at FROM menu_activity;
  DROP TABLE menu_activity;
  ALTER TABLE menu_activity_v39 RENAME TO menu_activity;
  CREATE INDEX menu_activity_user ON menu_activity(user_id, created_at);
  `,
  // 40: savings goals the person keeps ("save 500 for school fees by March") and what they said
  // they put aside or took out. The money stays where they keep it; the app never holds funds.
  `
  CREATE TABLE savings_goals (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    target_minor INTEGER NOT NULL CHECK (target_minor > 0 AND target_minor <= 100000000),
    saved_minor  INTEGER NOT NULL DEFAULT 0 CHECK (saved_minor >= 0),
    due_on       TEXT CHECK (due_on IS NULL OR due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  ) STRICT;
  CREATE INDEX savings_goals_user ON savings_goals(user_id);
  CREATE TABLE savings_entries (
    id           TEXT PRIMARY KEY,
    goal_id      TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
    created_at   TEXT NOT NULL
  ) STRICT;
  CREATE INDEX savings_entries_goal ON savings_entries(goal_id);
  `,
  // 41: the person's MoMo wallet, linked for free from the networks' own transaction messages
  // (read on their phone with consent, or pasted). Only the fields read are kept, never the text;
  // body_hash only stops the same message being counted twice.
  `
  CREATE TABLE wallet_messages (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network       TEXT CHECK (network IS NULL OR network IN ('mtn', 'telecel', 'at')),
    direction     TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    kind          TEXT NOT NULL CHECK (kind IN ('received', 'sent', 'payment', 'cash_out', 'cash_in', 'airtime', 'bill', 'other')),
    amount_minor  INTEGER NOT NULL CHECK (amount_minor > 0),
    fee_minor     INTEGER CHECK (fee_minor IS NULL OR fee_minor >= 0),
    balance_minor INTEGER CHECK (balance_minor IS NULL OR balance_minor >= 0),
    counterparty  TEXT CHECK (counterparty IS NULL OR length(counterparty) <= 60),
    txn_id        TEXT CHECK (txn_id IS NULL OR length(txn_id) <= 40),
    reference     TEXT CHECK (reference IS NULL OR length(reference) <= 40),
    source        TEXT NOT NULL CHECK (source IN ('phone', 'pasted')),
    body_hash     TEXT NOT NULL,
    message_at    TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    UNIQUE (user_id, body_hash)
  ) STRICT;
  CREATE INDEX wallet_messages_user ON wallet_messages(user_id, message_at);
  CREATE TABLE wallet_matches (
    menu_activity_id  TEXT PRIMARY KEY REFERENCES menu_activity(id) ON DELETE CASCADE,
    wallet_message_id TEXT NOT NULL REFERENCES wallet_messages(id) ON DELETE CASCADE,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
  ) STRICT;
  `,
  // 42: who owes the person money and whom they owe (a record they keep; no money moves). A
  // payment is typed by them or read from a MoMo message (wallet_message_id, counted once).
  `
  CREATE TABLE IF NOT EXISTS debts (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    direction    TEXT NOT NULL CHECK (direction IN ('owed_to_me', 'i_owe')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000),
    paid_minor   INTEGER NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    settled_at   TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS debts_user ON debts(user_id, settled_at);
  CREATE TABLE IF NOT EXISTS debt_payments (
    id                TEXT PRIMARY KEY,
    debt_id           TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_minor      INTEGER NOT NULL CHECK (amount_minor > 0),
    wallet_message_id TEXT UNIQUE REFERENCES wallet_messages(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS debt_payments_debt ON debt_payments(debt_id);
  `,
  // 43: "tell me when my balance is below GH₵20": checked against the network's own balance in
  // each MoMo message (wallet linked). below = 1 once alerted, so it alerts once per drop.
  `
  CREATE TABLE IF NOT EXISTS balance_alerts (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    min_minor  INTEGER NOT NULL CHECK (min_minor > 0 AND min_minor <= 100000000),
    below      INTEGER NOT NULL DEFAULT 0 CHECK (below IN (0, 1)),
    updated_at TEXT NOT NULL
  ) STRICT;
  `,
  // 44: repair. Two changes were both numbered 42 on the same day; a database that ran the
  // balance alerts as 42 skipped the debts tables. Creates them where missing (no-op elsewhere).
  `
  CREATE TABLE IF NOT EXISTS debts (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    direction    TEXT NOT NULL CHECK (direction IN ('owed_to_me', 'i_owe')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000),
    paid_minor   INTEGER NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    settled_at   TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS debts_user ON debts(user_id, settled_at);
  CREATE TABLE IF NOT EXISTS debt_payments (
    id                TEXT PRIMARY KEY,
    debt_id           TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_minor      INTEGER NOT NULL CHECK (amount_minor > 0),
    wallet_message_id TEXT UNIQUE REFERENCES wallet_messages(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS debt_payments_debt ON debt_payments(debt_id);
  `,  // 45: monthly budgets per spending category, and susu (group contributions) the person keeps
  // count of: what they paid in (typed, or read from a MoMo message, counted once) and their payout.
  `
  CREATE TABLE IF NOT EXISTS category_budgets (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category   TEXT NOT NULL CHECK (length(category) BETWEEN 1 AND 30),
    max_minor  INTEGER NOT NULL CHECK (max_minor > 0 AND max_minor <= 100000000),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, category)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS susu_groups (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000),
    frequency    TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
    collector    TEXT CHECK (collector IS NULL OR length(collector) <= 40),
    payout_on    TEXT CHECK (payout_on IS NULL OR payout_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    paid_out_minor INTEGER CHECK (paid_out_minor IS NULL OR paid_out_minor > 0),
    paid_out_at  TEXT,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS susu_groups_user ON susu_groups(user_id);
  CREATE TABLE IF NOT EXISTS susu_contributions (
    id                TEXT PRIMARY KEY,
    group_id          TEXT NOT NULL REFERENCES susu_groups(id) ON DELETE CASCADE,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_minor      INTEGER NOT NULL CHECK (amount_minor > 0),
    wallet_message_id TEXT UNIQUE REFERENCES wallet_messages(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS susu_contributions_group ON susu_contributions(group_id);
  `,
  // The MoMo wallet linked for free: the number (proven the person's: their sign-in number, or a
  // code texted to it) and its network (from the SIM, or chosen). The balance and history come from
  // the network's own messages (wallet_messages). code_hash: only while a code is waiting.
  `
  CREATE TABLE IF NOT EXISTS wallet_links (
    user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    msisdn          TEXT NOT NULL CHECK (msisdn GLOB '+233[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
    network         TEXT CHECK (network IS NULL OR network IN ('mtn', 'telecel', 'at')),
    verified_at     TEXT,
    code_hash       TEXT,
    code_expires_at TEXT,
    code_tries      INTEGER NOT NULL DEFAULT 0,
    codes_day       TEXT,
    codes_sent      INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  ) STRICT;
  `,
];
