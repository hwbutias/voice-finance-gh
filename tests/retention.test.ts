import { describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { RETENTION_RULES, runRetention, scheduleRetention } from "../src/db/retention.js";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const ago = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * 86_400_000 - extraMs).toISOString();
const count = (db: Database, table: string) => Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);

function seed(): Database {
  const db = openDatabase();
  db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'Ama', ?)").run(ago(800));
  db.prepare("INSERT INTO staff (id, email, name, role, created_at) VALUES ('s1', 'kofi@example.com', 'Kofi', 'support', ?)").run(ago(800));
  const code = db.prepare("INSERT INTO sign_in_codes (phone_e164, code_hash, sent_at, expires_at) VALUES (?, 'h', ?, ?)");
  code.run("+233200000001", ago(3), ago(2)); // expired two days ago: goes
  code.run("+233200000002", ago(0), ago(0, -600_000)); // still valid: stays
  const staffCode = db.prepare("INSERT INTO staff_codes (email, code_hash, sent_at, expires_at) VALUES (?, 'h', ?, ?)");
  staffCode.run("old@example.com", ago(3), ago(2));
  staffCode.run("new@example.com", ago(0), ago(0, 3_600_000)); // expired an hour ago: kept for a day
  const send = db.prepare("INSERT INTO sign_in_code_sends (phone_e164, at) VALUES ('+233200000001', ?)");
  send.run(ago(31));
  send.run(ago(29));
  const session = db.prepare("INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, 'u1', ?, 'Phone', ?, ?, ?, ?)");
  session.run("old-expired", "t1", ago(200), ago(120), ago(100), null); // ended 100 days ago: goes
  session.run("old-signed-out", "t2", ago(200), ago(95), ago(10), ago(95)); // signed out 95 days ago: goes
  session.run("recent-signed-out", "t3", ago(60), ago(30), ago(-30), ago(30)); // stays
  session.run("active", "t4", ago(10), ago(0), ago(-20), null); // stays
  const staffSession = db.prepare("INSERT INTO staff_sessions (id, staff_id, token_hash, created_at, expires_at, revoked_at) VALUES (?, 's1', ?, ?, ?, ?)");
  staffSession.run("ss-old", "st1", ago(200), ago(91), null);
  staffSession.run("ss-new", "st2", ago(1), ago(-1), null);
  const processed = db.prepare("INSERT INTO automation_processed_events (user_id, event_id, processed_at) VALUES ('u1', ?, ?)");
  processed.run("e-old", ago(91));
  processed.run("e-new", ago(89));
  const note = db.prepare("INSERT INTO notifications (id, user_id, kind, data, dedupe_key, created_at) VALUES (?, 'u1', 'bill_due', '{}', ?, ?)");
  note.run("n-old", "d1", ago(366));
  note.run("n-new", "d2", ago(364));
  const asked = db.prepare("INSERT INTO assistant_events (user_id, language, interpreter, outcome, at) VALUES ('u1', 'en', 'demo', 'understood', ?)");
  asked.run(ago(366));
  asked.run(ago(364));
  const phone = db.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, last_seen_at) VALUES (?, 'u1', ?, 'k', 'a', ?, ?)");
  phone.run("p-unused", "https://push.example/1", ago(300), ago(91)); // app not opened for 91 days: goes
  phone.run("p-used", "https://push.example/2", ago(300), ago(2)); // opened recently: stays
  return db;
}

describe("data retention clean-up", () => {
  it("deletes only records past their period", () => {
    const db = seed();
    const counts = runRetention(db, NOW);
    expect(counts).toEqual({
      sign_in_codes: 1,
      staff_codes: 1,
      sign_in_code_sends: 1,
      sessions: 2,
      staff_sessions: 1,
      push_subscriptions: 1,
      automation_processed_events: 1,
      notifications: 1,
      assistant_events: 1,
      feature_use: 0,
      closed_account_identity: 0,
    });
    expect(db.prepare("SELECT id FROM sessions ORDER BY id").all().map((r) => r.id)).toEqual(["active", "recent-signed-out"]);
    expect(count(db, "sign_in_codes")).toBe(1);
    expect(count(db, "staff_codes")).toBe(1);
    expect(count(db, "notifications")).toBe(1);
    expect(count(db, "assistant_events")).toBe(1);
    expect(db.prepare("SELECT id FROM push_subscriptions").all().map((r) => r.id)).toEqual(["p-used"]);
  });

  it("writes one audit line with counts only", () => {
    const db = seed();
    runRetention(db, NOW);
    const rows = db.prepare("SELECT staff_id, action, outcome, user_id, subject_id, detail, at FROM admin_audit WHERE action = 'retention_cleanup'").all();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({ staff_id: null, outcome: "ok", user_id: null, subject_id: null, at: NOW.toISOString() });
    const detail = JSON.parse(String(row.detail)) as Record<string, unknown>;
    expect(Object.keys(detail).sort()).toEqual(RETENTION_RULES.map((r) => r.name).sort());
    expect(Object.values(detail).every((v) => typeof v === "number")).toBe(true);
    expect(String(row.detail)).not.toContain("+233");
  });

  it("is safe to run again", () => {
    const db = seed();
    runRetention(db, NOW);
    const again = runRetention(db, NOW);
    expect(Object.values(again).every((n) => n === 0)).toBe(true);
  });

  it("never deletes money or audit records", () => {
    const names = RETENTION_RULES.map((r) => r.name) as readonly string[];
    for (const kept of ["transactions", "payments", "admin_audit", "users", "financial_accounts", "support_cases", "automation_executions"]) {
      expect(names).not.toContain(kept);
    }
  });

  it("runs at once when scheduled and keeps going after a failure", () => {
    const db = seed();
    const lines: string[] = [];
    const stop = scheduleRetention(db, (line) => lines.push(line));
    stop();
    // Real clock: the seeded records are at least as old today as on the fixed date.
    expect(lines[0]).toMatch(/^Data retention: removed \d+ expired records\.$/);
    db.close();
    const stop2 = scheduleRetention(db, (line) => lines.push(line));
    stop2();
    expect(lines.at(-1)).toMatch(/^Data retention failed:/);
  });
});
