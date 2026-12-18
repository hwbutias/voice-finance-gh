/** ADMIN-001 part 3a: support cases and disputes, assistant analytics, and system health. */
import { beforeEach, describe, expect, it } from "vitest";
import { PERMISSIONS } from "../src/admin/roles.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { MIGRATIONS } from "../src/db/schema.js";
import { cedis } from "../src/money.js";
import { DEMO_STAFF } from "../src/server/admin.js";
import { createDemoInterpreter } from "../src/server/demo-interpreter.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
const CODE = "123456";
const CUSTOMER = "customer-token-0123456789abcdef0123";

const call = async (method: string, path: string, body?: unknown, token?: string, query: Record<string, string> = {}, key?: string) =>
  (await handler({ method, path, query, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { "idempotency-key": key } : {}) }, body } as ApiRequest)) as {
    status: number;
    body: any;
  };

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  db.prepare("UPDATE users SET phone_e164 = '+233244123456' WHERE id = ?").run(DEMO_USER);
  handler = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${CUSTOMER}` ? DEMO_USER : null), { now: () => clock, newCode: () => CODE, interpreter: createDemoInterpreter() }).handler;
});

async function staff(email: string) {
  await call("POST", "/admin/auth/start", { email });
  return (await call("POST", "/admin/auth/verify", { email, code: CODE })).body.token as string;
}

let n = 0;
async function pay(outcome: "successful" | "unknown") {
  const p = await call("POST", "/transactions/prepare", { source_account_id: "mtn-momo-main", recipient_phone: "0558800487", amount_minor: cedis(30) }, CUSTOMER, {}, `key-support-${++n}`);
  const ack = p.body.risk?.level === "high" ? { risk_acknowledged: true } : {};
  await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor, ...ack }, CUSTOMER);
  await call("POST", `/transactions/${p.body.id}/authorise`, undefined, CUSTOMER);
  await call("POST", `/dev/transactions/${p.body.id}/approve`, undefined, CUSTOMER);
  await call("POST", `/dev/transactions/${p.body.id}/next-outcome`, { outcome }, CUSTOMER);
  await call("POST", `/transactions/${p.body.id}/submit`, undefined, CUSTOMER);
  return p.body.id as string;
}

/** The customer reports a problem with a payment in the app. */
async function report(reason: string, note?: string) {
  const id = await pay("unknown");
  const r = await call("POST", `/transactions/${id}/report`, { reason, ...(note ? { note } : {}) }, CUSTOMER);
  expect(r.status).toBe(201);
  return { caseId: r.body.case_id as string, transactionId: id };
}

describe("support cases and disputes", () => {
  it("support takes a dispute, notes it, waits on the provider, and resolves it once; nothing moves money", async () => {
    const { caseId, transactionId } = await report("money_not_arrived", "Sent to my brother, he has nothing");
    await report("other");
    const token = await staff("support@staff.demo");
    const list = (await call("GET", "/admin/cases", undefined, token)).body;
    expect(list.counts).toEqual({ unresolved: 2, unresolvedDisputes: 1, waitingOnProvider: 0 });
    expect((await call("GET", "/admin/cases", undefined, token, { disputes: "1" })).body.items.map((c: any) => c.id)).toEqual([caseId]);

    let c = (await call("GET", `/admin/cases/${caseId}`, undefined, token)).body.case;
    expect(c).toMatchObject({ reason: "money_not_arrived", isDispute: true, status: "open", customer: { phoneMasked: "024 ••• 3456" }, payment: { status: "unknown", recipient: "055 ••• 0487" } });
    c = (await call("POST", `/admin/cases/${caseId}/assign`, { to: "me" }, token)).body.case;
    expect(c.assignedTo).toMatchObject({ name: "Kojo Asare" });
    expect((await call("POST", `/admin/cases/${caseId}/notes`, { body: "Customer read me the PIN 4821 by mistake" }, token)).body.error).toBe("looks_like_secret");
    await call("POST", `/admin/cases/${caseId}/notes`, { body: "Asked MTN for the status of the reference." }, token);
    c = (await call("POST", `/admin/cases/${caseId}/status`, { status: "waiting_on_provider" }, token)).body.case;
    expect(c.status).toBe("waiting_on_provider");
    expect((await call("POST", `/admin/cases/${caseId}/status`, { status: "resolved" }, token)).status).toBe(400);
    c = (await call("POST", `/admin/cases/${caseId}/resolve`, { resolution: "provider_reversed", reason: "MTN reversed it to the customer's wallet." }, token)).body.case;
    expect(c).toMatchObject({ status: "resolved", resolution: "provider_reversed" });
    expect(c.notes.map((x: any) => x.kind)).toEqual(["assigned", "note", "status", "resolved"]);
    // Resolving records what the provider did; the payment itself is unchanged here.
    expect(c.payment.status).toBe("unknown");
    expect((await call("GET", `/transactions/${transactionId}`, undefined, CUSTOMER)).body.status).toBe("unknown");
    // Closed for good.
    expect((await call("POST", `/admin/cases/${caseId}/notes`, { body: "One more thing" }, token)).status).toBe(409);
    expect(() => db.prepare("UPDATE support_tickets SET status = 'open' WHERE id = ?").run(caseId)).toThrow(/closed/);
    expect(() => db.prepare("DELETE FROM ticket_notes").run()).toThrow(/cannot be deleted/);

    const auditor = await staff("auditor@staff.demo");
    const actions = (await call("GET", "/admin/audit", undefined, auditor)).body.entries.map((e: any) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["cases.assign", "cases.note", "cases.status", "cases.resolve", "cases.view"]));
    // An auditor or finance officer can read cases but not work them.
    const finance = await staff("finance@staff.demo");
    expect((await call("GET", `/admin/cases/${caseId}`, undefined, finance)).status).toBe(200);
    const other = (await call("GET", "/admin/cases", undefined, finance, { status: "open" })).body.items[0].id;
    expect((await call("POST", `/admin/cases/${other}/notes`, { body: "Looking" }, finance)).status).toBe(403);
  });
});

describe("assistant analytics", () => {
  it("counts what the assistant understood, by language and kind, without keeping the words", async () => {
    for (const text of ["Send Ama 20 cedis from MTN MoMo", "Fa sidi 20 kɔma Ama", "blah blah", "What's my balance?"]) await call("POST", "/assistant/interpret", { text }, CUSTOMER);
    const stored = JSON.stringify(db.prepare("SELECT * FROM assistant_events").all());
    expect(stored).not.toMatch(/Ama|blah|balance\?/);
    const token = await staff("technical@staff.demo");
    const a = (await call("GET", "/admin/analytics", undefined, token)).body.analytics;
    expect(a.total).toBe(4);
    // The demo rules answer "blah blah" with help, so all four count as understood.
    expect(a.outcomes).toEqual({ understood: 4 });
    expect(a.intents).toEqual(expect.arrayContaining([{ intent: "money_transfer", count: 2 }, { intent: "balance_enquiry", count: 1 }]));
    expect(a.byLanguage.reduce((t: number, l: any) => t + l.total, 0)).toBe(4);
    // A request the rules can't use is counted as unclear.
    db.prepare("INSERT INTO assistant_events (user_id, language, interpreter, outcome, at) VALUES (?, 'tw', 'demo_rules', 'unclear', ?)").run(DEMO_USER, clock.toISOString());
    const tw = (await call("GET", "/admin/analytics", undefined, token)).body.analytics.byLanguage.find((l: any) => l.key === "tw");
    expect(tw.total - tw.understood).toBeGreaterThanOrEqual(1);
    expect((await call("GET", "/admin/analytics", undefined, token, { days: "12" })).status).toBe(400);
  });
});

describe("system health", () => {
  it("reports the database, the server and each provider's recent results", async () => {
    await pay("successful");
    await pay("successful");
    const token = await staff("technical@staff.demo");
    const h = (await call("GET", "/admin/health", undefined, token)).body.health;
    expect(h.database).toEqual({ ok: true, schemaVersion: MIGRATIONS.length, latestVersion: MIGRATIONS.length });
    const mtn = h.providers.find((p: any) => p.provider === "mtn-momo");
    expect(mtn).toMatchObject({ last24h: { successful: 2 }, successRate: 1, state: "ok", simulated: true });
    expect(h.providers.find((p: any) => p.provider === "gcb")?.state ?? "no_traffic").toBe("no_traffic");
  });

  it("shows when the last backup worked or failed (from the backup job's audit lines)", async () => {
    const token = await staff("technical@staff.demo");
    expect((await call("GET", "/admin/health", undefined, token)).body.health.backup).toEqual({ lastOkAt: null, lastFailedAt: null });
    const line = db.prepare("INSERT INTO admin_audit (staff_id, action, outcome, detail, at) VALUES (NULL, 'database_backup', ?, '{}', ?)");
    line.run("ok", "2026-12-18T01:00:00.000Z");
    line.run("failed", "2026-12-17T01:00:00.000Z");
    expect((await call("GET", "/admin/health", undefined, token)).body.health.backup).toEqual({ lastOkAt: "2026-12-18T01:00:00.000Z", lastFailedAt: "2026-12-17T01:00:00.000Z" });
  });
});

describe("least privilege for part 3a", () => {
  it("each role reaches only its pages", async () => {
    const pages = [
      ["/admin/cases", "cases.view"],
      ["/admin/analytics", "analytics.view"],
      ["/admin/health", "health.view"],
    ] as const;
    for (const s of DEMO_STAFF) {
      const token = await staff(s.email);
      for (const [path, permission] of pages) {
        expect((await call("GET", path, undefined, token)).status, `${s.role} ${path}`).toBe((PERMISSIONS[permission] as readonly string[]).includes(s.role) ? 200 : 403);
      }
    }
  });
});
