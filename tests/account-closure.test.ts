/** Closing an account (decision 12): what stops at once, what is deleted, what is kept for 5 years. */
import { beforeEach, describe, expect, it } from "vitest";
import { closeAccount, openDatabase, type Database } from "../src/db/index.js";
import { runRetention } from "../src/db/retention.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
const code = "123456";
const DEMO_PHONE = "024 412 3456";

const call = async (method: string, path: string, body?: unknown, token?: string) =>
  (await handler({ method, path, query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };
const count = (sql: string, ...args: string[]) => Number((db.prepare(sql).get(...args) as { n: number }).n);

async function signIn(phone: string, device = "Test phone") {
  clock = new Date(clock.getTime() + 60_000);
  expect((await call("POST", "/auth/register", { phone })).status).toBe(202);
  const r = await call("POST", "/auth/verify", { phone, code, device });
  expect(r.status).toBe(200);
  return r.body as { token: string; session_id: string; user: { id: string; new_user: boolean } };
}

/** Two finished payments on the demo user's first account (the demo seeds none in the database). */
function seedPayments() {
  const account = (db.prepare("SELECT id FROM financial_accounts WHERE user_id = ? LIMIT 1").get(DEMO_USER) as { id: string }).id;
  const insert = db.prepare(
    "INSERT INTO transactions (id, user_id, status, amount_minor, source_account_id, recipient_id, created_at, updated_at) VALUES (?, ?, 'successful', 500, ?, 'r', ?, ?)",
  );
  for (const id of ["t1", "t2"]) insert.run(id, DEMO_USER, account, clock.toISOString(), clock.toISOString());
}
const settleDemoPayments = seedPayments;

beforeEach(() => {
  clock = new Date("2026-12-18T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, sessionAuthenticator(db, () => clock), { now: () => clock, newCode: () => code }).handler;
});

describe("closing an account", () => {
  it("needs a signed-in phone and an explicit confirmation", async () => {
    const s = await signIn(DEMO_PHONE);
    expect((await call("POST", "/auth/close-account", undefined)).status).toBe(401);
    expect((await call("POST", "/auth/close-account", {}, s.token)).body.error).toBe("confirmation_needed");
    expect((await call("POST", "/auth/close-account", { confirm: "yes" }, s.token)).status).toBe(400);
    expect(count("SELECT count(*) AS n FROM users WHERE closed_at IS NOT NULL")).toBe(0);
  });

  it("waits while a payment is in progress", async () => {
    const s = await signIn(DEMO_PHONE);
    seedPayments();
    db.prepare("UPDATE transactions SET status = 'processing' WHERE id = 't1'").run();
    const r = await call("POST", "/auth/close-account", { confirm: "close_my_account" }, s.token);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "payments_in_progress", payments_in_progress: 1 });
    expect((await call("GET", "/accounts", undefined, s.token)).status).toBe(200);
  });

  it("signs out every phone, stops rules, disconnects accounts and removes alerts; keeps money records", async () => {
    const a = await signIn(DEMO_PHONE, "Phone A");
    const b = await signIn(DEMO_PHONE, "Phone B");
    settleDemoPayments();
    const payments = count("SELECT count(*) AS n FROM transactions WHERE user_id = ?", DEMO_USER);
    expect(payments).toBeGreaterThan(0);

    const r = await call("POST", "/auth/close-account", { confirm: "close_my_account" }, a.token);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ closed: true, closed_at: clock.toISOString() });

    for (const token of [a.token, b.token]) expect((await call("GET", "/accounts", undefined, token)).status).toBe(401);
    expect(count("SELECT count(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL", DEMO_USER)).toBe(0);
    expect(count("SELECT count(*) AS n FROM automation_rules WHERE user_id = ? AND deleted_at IS NULL", DEMO_USER)).toBe(0);
    expect(count("SELECT count(*) AS n FROM automation_rules WHERE user_id = ? AND status = 'active'", DEMO_USER)).toBe(0);
    expect(count("SELECT count(*) AS n FROM financial_accounts WHERE user_id = ? AND revoked_at IS NULL", DEMO_USER)).toBe(0);
    expect(count("SELECT count(*) AS n FROM statement_lines WHERE user_id = ? AND source = 'demo'", DEMO_USER)).toBe(0);
    for (const table of ["notifications", "push_subscriptions", "saved_billers", "bill_reminders", "insight_corrections"]) {
      expect(count(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`, DEMO_USER)).toBe(0);
    }
    // Kept for 5 years (Act 1044 s.32).
    expect(count("SELECT count(*) AS n FROM transactions WHERE user_id = ?", DEMO_USER)).toBe(payments);
    expect(count("SELECT count(*) AS n FROM users WHERE id = ? AND phone_e164 IS NOT NULL", DEMO_USER)).toBe(1);

    const audit = db.prepare("SELECT staff_id, outcome, user_id, detail FROM admin_audit WHERE action = 'account_closed'").all();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ staff_id: null, outcome: "ok", user_id: DEMO_USER });
    expect(String(audit[0]!.detail)).not.toMatch(/\+233|Akua/);
  });

  it("can't be done twice, and the number then opens a new, empty account", async () => {
    const s = await signIn(DEMO_PHONE);
    settleDemoPayments();
    expect((await call("POST", "/auth/close-account", { confirm: "close_my_account" }, s.token)).status).toBe(200);
    expect(closeAccount(db, DEMO_USER, clock)).toEqual({ closed: false, reason: "already_closed" });

    const again = await signIn(DEMO_PHONE);
    expect(again.user.new_user).toBe(true);
    expect(again.user.id).not.toBe(DEMO_USER);
    expect((await call("GET", "/accounts", undefined, again.token)).body.accounts).toHaveLength(0);
  });

  it("the development token can't close the demo account", async () => {
    const dev = createDevServer(db, () => DEMO_USER, { now: () => clock }).handler;
    const r = (await dev({ method: "POST", path: "/auth/close-account", query: {}, headers: { authorization: "Bearer dev" }, body: { confirm: "close_my_account" } } as ApiRequest)) as { status: number; body: any };
    expect(r.status).toBe(403);
  });

  it("five years after closing, the name and number are removed; money records stay", async () => {
    const s = await signIn(DEMO_PHONE);
    settleDemoPayments();
    await call("POST", "/auth/close-account", { confirm: "close_my_account" }, s.token);
    const payments = count("SELECT count(*) AS n FROM transactions WHERE user_id = ?", DEMO_USER);

    expect(runRetention(db, new Date("2031-12-17T10:00:00Z")).closed_account_identity).toBe(0);
    expect(runRetention(db, new Date("2031-12-19T10:00:00Z")).closed_account_identity).toBe(1);
    expect(db.prepare("SELECT phone_e164, display_name FROM users WHERE id = ?").get(DEMO_USER)).toEqual({ phone_e164: null, display_name: "" });
    expect(count("SELECT count(*) AS n FROM transactions WHERE user_id = ?", DEMO_USER)).toBe(payments);
  });
});
