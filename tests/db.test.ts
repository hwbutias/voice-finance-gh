import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, MIGRATIONS, openDatabase, schemaVersion, TransactionRepository, type Database } from "../src/db/index.js";
import { createTransaction, transition, type Transaction, type TransactionEvent } from "../src/lifecycle.js";
import { cedis, pesewas } from "../src/money.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let db: Database;
let accounts: AccountRepository;
let repo: TransactionRepository;

beforeEach(() => {
  db = openDatabase();
  accounts = new AccountRepository(db);
  repo = new TransactionRepository(db);
  accounts.addUser({ id: "u1", displayName: "Akua", preferredLanguage: "tw" }, NOW);
  accounts.addUser({ id: "u2", displayName: "Kwame", preferredLanguage: "en" }, NOW);
  accounts.linkAccount(
    { id: "acc-mtn", userId: "u1", providerId: "mtn-momo", kind: "mobile_money", displayName: "MTN MoMo", identifierMasked: "024 ••• 4321", providerAccountRef: "DEMO-MTN-LINK-1" },
    NOW,
  );
});

const draft = (id = "tx1", amount = cedis(100)) => createTransaction(id, { amount, fee: null, sourceAccountId: "acc-mtn", recipientId: "+233558800487" });

/** Apply events in memory, the way the lifecycle tests do. */
function run(tx: Transaction, events: TransactionEvent[]): Transaction {
  return events.reduce((t, e, i) => {
    const r = transition(t, e, later(i + 1));
    if (!r.ok) throw new Error(r.message);
    return r.transaction;
  }, tx);
}

const TO_CONFIRMED: TransactionEvent[] = [
  { type: "start_validation" },
  { type: "recipient_verified" },
  { type: "fee_quoted", fee: pesewas(100) },
  { type: "request_confirmation" },
  { type: "user_confirmed" },
];

describe("structure", () => {
  it("migrations run once and can be re-run safely", () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-db-"));
    try {
      const path = join(dir, "test.db");
      const first = openDatabase(path);
      expect(schemaVersion(first)).toBe(MIGRATIONS.length);
      first.close();
      const again = openDatabase(path);
      expect(schemaVersion(again)).toBe(MIGRATIONS.length);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("has no column that could hold a PIN, password, OTP or secret", () => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>;
    const columns = tables.flatMap(({ name }) => (db.prepare(`PRAGMA table_info(${name})`).all() as Array<{ name: string }>).map((c) => `${name}.${c.name}`));
    expect(columns.length).toBeGreaterThan(20);
    expect(columns.filter((c) => /pin|password|passcode|otp|secret|cvv/i.test(c))).toEqual([]);
  });

  it("money must be whole, positive pesewas", () => {
    const insert = (amount: unknown) =>
      db
        .prepare(
          "INSERT INTO transactions (id, user_id, status, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, 'u1', 'draft', ?, 'acc-mtn', 'r', 'x', 'x')",
        )
        .run(`m-${String(amount)}`, amount as number);
    expect(() => insert(10.5)).toThrow();
    expect(() => insert("1000")).not.toThrow(); // SQLite STRICT converts a clean integer string…
    expect(db.prepare("SELECT typeof(amount_minor) AS t FROM transactions WHERE id = 'm-1000'").get()).toEqual({ t: "integer" }); // …and stores an integer
    expect(() => insert("10.50")).toThrow();
    expect(() => insert(0)).toThrow();
    expect(() => insert(-5)).toThrow();
  });

  it("rejects unknown statuses and other currencies", () => {
    const base = "INSERT INTO transactions (id, user_id, status, currency, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, 'u1', ?, ?, 100, 'acc-mtn', 'r', 'x', 'x')";
    expect(() => db.prepare(base).run("s1", "done", "GHS")).toThrow();
    expect(() => db.prepare(base).run("s2", "draft", "USD")).toThrow();
  });

  it("enforces links between records", () => {
    const r = () => repo.create("nobody", draft(), { now: NOW });
    expect(r).toThrow(/FOREIGN KEY/);
  });

  it("refuses to store an unmasked account number", () => {
    expect(() =>
      accounts.linkAccount({ id: "a2", userId: "u1", providerId: "gcb", kind: "bank", displayName: "GCB", identifierMasked: "1021304050607", providerAccountRef: "R" }, NOW),
    ).toThrow(/masked/);
  });

  it("knows which accounts a user owns", () => {
    expect(accounts.owns("u1", "acc-mtn")).toBe(true);
    expect(accounts.owns("u2", "acc-mtn")).toBe(false);
    expect(accounts.accountsOf("u1").map((a) => a.identifierMasked)).toEqual(["024 ••• 4321"]);
    expect(accounts.getUser("u1")?.preferredLanguage).toBe("tw");
  });
});

describe("saving and loading transactions", () => {
  it("round-trips exactly, history included", () => {
    repo.create("u1", draft(), { now: NOW });
    let stored = repo.get("tx1")!;
    for (const [i, event] of TO_CONFIRMED.entries()) {
      const r = repo.apply("tx1", event, later(i + 1));
      if (!r.ok) throw new Error(r.message);
      stored = r.value;
    }
    expect(repo.get("tx1")).toEqual(stored);
    expect(stored.transaction).toEqual(run(draft(), TO_CONFIRMED));
    expect(stored.version).toBe(6);
    expect(stored.transaction.confirmedDetails).toEqual({ amount: cedis(100), fee: pesewas(100), sourceAccountId: "acc-mtn", recipientId: "+233558800487" });
  });

  it("a refused event changes nothing", () => {
    repo.create("u1", draft(), { now: NOW });
    const r = repo.apply("tx1", { type: "provider_status", status: "successful", providerReference: "X" }, NOW);
    expect(r).toMatchObject({ ok: false, error: "event_not_allowed" });
    expect(repo.get("tx1")).toMatchObject({ version: 1, transaction: { status: "draft", history: [] } });
  });

  it("an event that changes nothing doesn't bump the version", () => {
    repo.create("u1", draft(), { now: NOW });
    const r = repo.apply("tx1", { type: "change_details", changes: { amount: cedis(100) } }, NOW);
    expect(r).toMatchObject({ ok: true, value: { version: 1 } });
  });

  it("refuses to save from an out-of-date copy", () => {
    repo.create("u1", draft(), { now: NOW });
    const a = repo.get("tx1")!;
    const b = repo.get("tx1")!;
    const fromA = transition(a.transaction, { type: "start_validation" }, later(1));
    const fromB = transition(b.transaction, { type: "cancel" }, later(1));
    if (!fromA.ok || !fromB.ok) throw new Error("setup");
    expect(repo.save(fromA.transaction, a.version, later(1)).ok).toBe(true);
    expect(repo.save(fromB.transaction, b.version, later(1))).toMatchObject({ ok: false, error: "stale_version" });
    expect(repo.get("tx1")?.transaction.status).toBe("validating");
  });

  it("refuses to rewrite history", () => {
    repo.create("u1", draft(), { now: NOW });
    const r1 = repo.apply("tx1", { type: "start_validation" }, later(1));
    if (!r1.ok) throw new Error("setup");
    const forged: Transaction = { ...r1.value.transaction, history: [{ ...r1.value.transaction.history[0]!, at: "2020-01-01T00:00:00Z" }] };
    expect(repo.save(forged, r1.value.version, later(2))).toMatchObject({ ok: false, error: "history_rewritten" });
    const shorter: Transaction = { ...r1.value.transaction, history: [] };
    expect(repo.save(shorter, r1.value.version, later(2))).toMatchObject({ ok: false, error: "history_rewritten" });
  });

  it("history rows can't be edited or deleted, even directly", () => {
    repo.create("u1", draft(), { now: NOW });
    repo.apply("tx1", { type: "start_validation" }, later(1));
    expect(() => db.exec("UPDATE transaction_events SET to_status = 'successful'")).toThrow(/append-only/);
    expect(() => db.exec("DELETE FROM transaction_events")).toThrow(/append-only/);
  });

  it("a provider reference can belong to one transaction only", () => {
    const submitted = (id: string) => {
      repo.create("u1", draft(id), { now: NOW });
      for (const e of [...TO_CONFIRMED, { type: "authorisation_approved", authorisationReference: `AUTH-${id}` }] as TransactionEvent[]) {
        const r = repo.apply(id, e, later(1));
        if (!r.ok) throw new Error(r.message);
      }
    };
    submitted("tx1");
    submitted("tx2");
    expect(repo.apply("tx1", { type: "submitted", providerReference: "REF-1" }, later(2)).ok).toBe(true);
    expect(repo.apply("tx2", { type: "submitted", providerReference: "REF-1" }, later(2))).toMatchObject({ ok: false, error: "duplicate_provider_reference" });
  });

  it("lists a user's transactions, newest first, and only theirs", () => {
    repo.create("u1", draft("old"), { now: NOW });
    repo.create("u1", draft("new"), { now: later(5) });
    expect(repo.listByUser("u1").map((s) => s.transaction.id)).toEqual(["new", "old"]);
    expect(repo.listByUser("u2")).toEqual([]);
  });
});

describe("retries and duplicates", () => {
  it("the same idempotency key returns the original transaction", () => {
    const first = repo.create("u1", draft("tx1"), { now: NOW, idempotencyKey: "req-1" });
    const retry = repo.create("u1", draft("tx1-retry"), { now: later(1), idempotencyKey: "req-1" });
    expect(first).toMatchObject({ ok: true, value: { created: true } });
    expect(retry).toMatchObject({ ok: true, value: { created: false, transaction: { id: "tx1" } } });
    expect(repo.listByUser("u1")).toHaveLength(1);
  });

  it("a retry still matches after the payment moved on (fee quoted)", () => {
    repo.create("u1", draft("tx1"), { now: NOW, idempotencyKey: "req-1" });
    repo.apply("tx1", { type: "start_validation" }, later(1));
    repo.apply("tx1", { type: "recipient_verified" }, later(2));
    repo.apply("tx1", { type: "fee_quoted", fee: pesewas(100) }, later(3));
    expect(repo.create("u1", draft("tx1-retry"), { now: later(4), idempotencyKey: "req-1" })).toMatchObject({ ok: true, value: { created: false, transaction: { id: "tx1" } } });
  });

  it("the same key with different details is refused", () => {
    repo.create("u1", draft("tx1", cedis(100)), { now: NOW, idempotencyKey: "req-1" });
    expect(repo.create("u1", draft("tx2", cedis(500)), { now: NOW, idempotencyKey: "req-1" })).toMatchObject({ ok: false, error: "idempotency_conflict" });
  });

  it("idempotency keys are per user", () => {
    accounts.linkAccount({ id: "acc-u2", userId: "u2", providerId: "mtn-momo", kind: "mobile_money", displayName: "MTN", identifierMasked: "055 ••• 0001", providerAccountRef: "DEMO-2" }, NOW);
    repo.create("u1", draft("tx1"), { now: NOW, idempotencyKey: "req-1" });
    const other = createTransaction("tx2", { amount: cedis(100), fee: null, sourceAccountId: "acc-u2", recipientId: "+233558800487" });
    expect(repo.create("u2", other, { now: NOW, idempotencyKey: "req-1" })).toMatchObject({ ok: true, value: { created: true } });
  });

  it("stores a provider callback once, however often it arrives", () => {
    repo.create("u1", draft(), { now: NOW });
    const cb = { providerReference: "REF-1", status: "pending", channel: "webhook", receivedAt: "2026-12-15T10:05:00.000Z" } as const;
    expect(repo.recordCallback("tx1", cb)).toEqual({ duplicate: false });
    expect(repo.recordCallback("tx1", cb)).toEqual({ duplicate: true });
    expect(repo.recordCallback("tx1", { ...cb, status: "successful", receivedAt: "2026-12-15T10:09:00.000Z" })).toEqual({ duplicate: false });
    expect(repo.callbacks("tx1").map((c) => c.status)).toEqual(["pending", "successful"]);
  });
});

describe("persistence", () => {
  const dir = mkdtempSync(join(tmpdir(), "vf-db-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("data survives closing and reopening the database", () => {
    const path = join(dir, "persist.db");
    const first = openDatabase(path);
    new AccountRepository(first).addUser({ id: "u1", displayName: "Akua", preferredLanguage: "en" }, NOW);
    new AccountRepository(first).linkAccount({ id: "acc-mtn", userId: "u1", providerId: "mtn-momo", kind: "mobile_money", displayName: "MTN MoMo", identifierMasked: "024 ••• 4321", providerAccountRef: "L1" }, NOW);
    const r = new TransactionRepository(first);
    r.create("u1", draft(), { now: NOW });
    r.apply("tx1", { type: "start_validation" }, later(1));
    first.close();

    const reopened = new TransactionRepository(openDatabase(path)).get("tx1");
    expect(reopened).toMatchObject({ version: 2, transaction: { status: "validating", history: [{ from: "draft", to: "validating" }] } });
  });
});
