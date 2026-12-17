/** ADMIN-001 part 2: read-only monitoring of payments, reconciliation, customers, agents and automation. */
import { beforeEach, describe, expect, it } from "vitest";
import { PERMISSIONS } from "../src/admin/roles.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { DEMO_STAFF } from "../src/server/admin.js";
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
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  db.prepare("UPDATE users SET phone_e164 = '+233244123456' WHERE id = ?").run(DEMO_USER);
  handler = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${CUSTOMER}` ? DEMO_USER : null), { now: () => clock, newCode: () => CODE }).handler;
});

async function staff(email: string) {
  await call("POST", "/admin/auth/start", { email });
  return (await call("POST", "/admin/auth/verify", { email, code: CODE })).body.token as string;
}

let n = 0;
/** A payment from the demo customer, finishing with the given provider outcome. */
async function pay(outcome: "successful" | "unknown", amount = 20) {
  const p = await call("POST", "/transactions/prepare", { source_account_id: "mtn-momo-main", recipient_phone: "0558800487", amount_minor: cedis(amount) }, CUSTOMER, {}, `key-admin-${++n}`);
  const ack = p.body.risk?.level === "high" ? { risk_acknowledged: true } : {};
  await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor, ...ack }, CUSTOMER);
  await call("POST", `/transactions/${p.body.id}/authorise`, undefined, CUSTOMER);
  await call("POST", `/dev/transactions/${p.body.id}/approve`, undefined, CUSTOMER);
  await call("POST", `/dev/transactions/${p.body.id}/next-outcome`, { outcome }, CUSTOMER);
  const s = await call("POST", `/transactions/${p.body.id}/submit`, undefined, CUSTOMER);
  if (s.body.status !== outcome) throw new Error(JSON.stringify({ p: p.body, s: s.body }).slice(0, 600));
  return p.body.id as string;
}

describe("payments and reconciliation", () => {
  it("operations sees payments masked, spots one stuck in 'unknown', and opens its history", async () => {
    const ok = await pay("successful");
    const stuck = await pay("unknown");
    const token = await staff("operations@staff.demo");
    let list = (await call("GET", "/admin/payments", undefined, token)).body.items;
    expect(list.map((p: any) => p.id)).toEqual([stuck, ok]);
    expect(list[1]).toMatchObject({ status: "successful", kind: "transfer", amount: 2000, recipient: "055 ••• 0487", customer: { phoneMasked: "024 ••• 3456" }, needsAttention: false });
    expect(list[1].providerReference).toMatch(/^••• .{4}$/);
    expect(JSON.stringify(list)).not.toMatch(/558800487|244123456/);
    // Not stuck yet; after 15 minutes it needs attention.
    expect((await call("GET", "/admin/payments", undefined, token, { attention: "1" })).body.items).toHaveLength(0);
    later(16);
    list = (await call("GET", "/admin/payments", undefined, token, { attention: "1" })).body.items;
    expect(list.map((p: any) => p.id)).toEqual([stuck]);
    const detail = (await call("GET", `/admin/payments/${stuck}`, undefined, token)).body.payment;
    expect(detail.events.map((e: any) => e.to)).toContain("unknown");
    expect(detail.providerUpdates.at(-1)).toMatchObject({ status: "unknown" });
    expect((await call("GET", "/admin/payments", undefined, token, { status: "nonsense" })).status).toBe(400);

    const recon = (await call("GET", "/admin/reconciliation", undefined, token)).body.reconciliation;
    expect(recon.providers).toEqual([expect.objectContaining({ provider: "mtn-momo", successful: expect.objectContaining({ count: 1, amount: 2000 }), open: 1 })]);
    expect(recon.issues).toEqual([{ transactionId: stuck, ours: "unknown", theirs: "unknown", problem: "not_final" }]);
  });

  it("flags a payment where our record and the provider's last word disagree", async () => {
    const id = await pay("successful");
    db.prepare("INSERT INTO provider_callbacks (transaction_id, provider_reference, status, channel, received_at, dedupe_key) VALUES (?, 'X', 'failed', 'webhook', ?, 'late-1')").run(id, later(1).toISOString());
    const token = await staff("finance@staff.demo");
    expect((await call("GET", "/admin/reconciliation", undefined, token)).body.reconciliation.issues).toEqual([{ transactionId: id, ours: "successful", theirs: "failed", problem: "status_differs" }]);
    expect((await call("GET", "/admin/reconciliation", undefined, token, { day: "16-12-2026" })).status).toBe(400);
  });
});

describe("customers and agents", () => {
  it("support finds a customer only by number or ID, sees them masked, and the lookup is audited", async () => {
    await pay("successful");
    const token = await staff("support@staff.demo");
    expect((await call("GET", "/admin/customers", undefined, token)).status).toBe(400);
    expect((await call("GET", "/admin/customers", undefined, token, { q: "Akua" })).body.items).toEqual([]);
    const found = (await call("GET", "/admin/customers", undefined, token, { q: "024 412 3456" })).body.items;
    expect(found).toEqual([expect.objectContaining({ id: DEMO_USER, phoneMasked: "024 ••• 3456", isAgent: true })]);
    const c = (await call("GET", `/admin/customers/${DEMO_USER}`, undefined, token)).body.customer;
    expect(c.linkedAccounts.length).toBeGreaterThan(2);
    expect(c.recentPayments).toHaveLength(1);
    expect(JSON.stringify(c)).not.toMatch(/244123456|provider_account_ref/);

    const auditor = await staff("auditor@staff.demo");
    const entries = (await call("GET", "/admin/audit", undefined, auditor)).body.entries;
    const search = entries.find((e: any) => e.action === "customers.search" && e.detail.count === 1);
    expect(search.detail.query).toBe("••• 3456");
    expect(entries.some((e: any) => e.action === "customers.view" && e.userId === DEMO_USER)).toBe(true);
  });

  it("operations sees agents' cash and floats", async () => {
    const token = await staff("operations@staff.demo");
    const agents = (await call("GET", "/admin/agents", undefined, token)).body.items;
    expect(agents).toHaveLength(1);
    expect(agents[0].floats.map((f: any) => f.network)).toEqual(["at", "mtn", "telecel"]);
    expect(agents[0].customer.phoneMasked).toBe("024 ••• 3456");
  });
});

describe("automation monitoring", () => {
  it("shows rules by status and what ran in the last 7 days", async () => {
    const created = await call("POST", "/automation/rules", { name: "Keep MoMo low", source_account_id: "mtn-momo-main", destination_account_id: "gcb-savings", max_balance_minor: cedis(100), daily_limit_minor: cedis(5_000) }, CUSTOMER);
    expect(created.status).toBe(201);
    const id = created.body.rules[0].id;
    expect((await call("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: "2027-12-01T00:00:00Z" }, CUSTOMER)).status).toBe(200);
    expect((await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(500) }, CUSTOMER)).status).toBe(200);
    const token = await staff("technical@staff.demo");
    const a = (await call("GET", "/admin/automation", undefined, token)).body.automation;
    expect(a.rules).toMatchObject({ active: 1 });
    expect(a.last7Days.planned + a.last7Days.skipped).toBeGreaterThan(0);
    const ops = await staff("operations@staff.demo");
    const automatic = (await call("GET", "/admin/payments", undefined, ops, { kind: "automatic" })).body.items;
    expect(automatic.length).toBe(a.last7Days.planned);
    for (const p of automatic) expect(p.recipient).toBe("own account");
  });
});

describe("least privilege for part 2", () => {
  it("each role reaches only its monitoring pages", async () => {
    const pages = [
      ["/admin/payments", "payments.view"],
      ["/admin/reconciliation", "reconciliation.view"],
      ["/admin/agents", "agents.view"],
      ["/admin/automation", "automation.view"],
    ] as const;
    for (const s of DEMO_STAFF) {
      const token = await staff(s.email);
      for (const [path, permission] of pages) {
        expect((await call("GET", path, undefined, token)).status, `${s.role} ${path}`).toBe((PERMISSIONS[permission] as readonly string[]).includes(s.role) ? 200 : 403);
      }
      const lookup = await call("GET", "/admin/customers", undefined, token, { q: DEMO_USER });
      expect(lookup.status, `${s.role} customers`).toBe((PERMISSIONS["customers.view"] as readonly string[]).includes(s.role) ? 200 : 403);
    }
    // Everything here is read-only: no write route exists.
    const ops = await staff("operations@staff.demo");
    for (const path of ["/admin/payments/x/retry", "/admin/payments/x/reverse", "/admin/customers/x/unlock", "/admin/automation/x/run"]) {
      expect((await call("POST", path, {}, ops)).status).toBe(404);
    }
  });
});
