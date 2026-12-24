/** Two changes were both numbered 42; a database that ran the balance alerts as 42 still gets the debts tables. */
import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db/database.js";
import { MIGRATIONS } from "../src/db/schema.js";

describe("migration repair after the double 42", () => {
  it("a database that applied the balance alerts as 42 ends with every table", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT;");
    // Up to the wallet as they were, then the balance alerts in the debts' place (the old order).
    const wallet = MIGRATIONS.findIndex((m) => m.includes("CREATE TABLE wallet_messages"));
    const alerts = MIGRATIONS.findIndex((m) => m.includes("balance_alerts"));
    MIGRATIONS.slice(0, wallet + 1).forEach((sql, i) => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations VALUES (?, 'x')").run(i + 1);
    });
    db.exec(MIGRATIONS[alerts]!);
    db.prepare("INSERT INTO schema_migrations VALUES (?, 'x')").run(wallet + 2);
    migrate(db as never);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name);
    expect(tables).toEqual(expect.arrayContaining(["debts", "debt_payments", "balance_alerts", "wallet_messages"]));
  });
});
