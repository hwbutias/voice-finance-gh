/** ADMIN-001 part 1: staff sign-in, roles, the review queue and the audit trail. */
import { beforeEach, describe, expect, it } from "vitest";
import { PERMISSIONS, STAFF_ROLES } from "../src/admin/roles.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { maskRecipient } from "../src/db/admin.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import { DEMO_STAFF, STAFF_SESSION_MS } from "../src/server/admin.js";
import { createDevServer, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
const CODE = "123456";

const call = async (method: string, path: string, body?: unknown, token?: string, query: Record<string, string> = {}) =>
  (await handler({ method, path, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, sessionAuthenticator(db, () => clock), { now: () => clock, newCode: () => CODE }).handler;
});

async function staffSignIn(email: string) {
  expect((await call("POST", "/admin/auth/start", { email })).body).toEqual({ sent: true, demo_code: CODE });
  const r = await call("POST", "/admin/auth/verify", { email, code: CODE });
  expect(r.status).toBe(200);
  return r.body.token as string;
}

async function customerSignIn() {
  await call("POST", "/auth/register", { phone: "024 412 3456" });
  const r = await call("POST", "/auth/verify", { phone: "024 412 3456", code: CODE, device: "Akua's phone" });
  return r.body.token as string;
}

/** A customer reports a scam from the Safety screen: that is flagged for review. */
async function flagged() {
  const token = await customerSignIn();
  expect((await call("POST", "/safety/reports", { reason: "pressured" }, token)).status).toBe(201);
  return token;
}

describe("staff sign-in", () => {
  it("is separate from customers, with a one-time code and an 8-hour session", async () => {
    const token = await staffSignIn("Fraud.Analyst@staff.demo");
    const me = await call("GET", "/admin/me", undefined, token);
    expect(me.body.staff).toMatchObject({ name: "Abena Darko", role: "fraud_analyst", permissions: expect.arrayContaining(["overview.view", "reviews.view", "reviews.decide"]) });
    // A staff token opens nothing in the customer API, and a customer token opens no admin page.
    expect((await call("GET", "/transactions", undefined, token)).status).toBe(401);
    const customer = await customerSignIn();
    expect((await call("GET", "/admin/me", undefined, customer)).status).toBe(401);
    // Sessions end after 8 hours, or on sign-out.
    clock = new Date(clock.getTime() + STAFF_SESSION_MS + 1000);
    expect((await call("GET", "/admin/me", undefined, token)).status).toBe(401);
    const again = await staffSignIn("fraud.analyst@staff.demo");
    expect((await call("POST", "/admin/auth/sign-out", undefined, again)).status).toBe(200);
    expect((await call("GET", "/admin/me", undefined, again)).status).toBe(401);
  });

  it("answers the same for an unknown email, limits tries, and audits failures", async () => {
    expect((await call("POST", "/admin/auth/start", { email: "nobody@staff.demo" })).body).toEqual({ sent: true });
    expect((await call("POST", "/admin/auth/verify", { email: "nobody@staff.demo", code: CODE })).status).toBe(401);
    await call("POST", "/admin/auth/start", { email: "auditor@staff.demo" });
    for (let i = 0; i < 5; i++) expect((await call("POST", "/admin/auth/verify", { email: "auditor@staff.demo", code: "000000" })).status).toBe(401);
    expect((await call("POST", "/admin/auth/verify", { email: "auditor@staff.demo", code: CODE })).status).toBe(429);
    later(1);
    const token = await staffSignIn("auditor@staff.demo");
    const entries = (await call("GET", "/admin/audit", undefined, token)).body.entries as Array<{ action: string; outcome: string }>;
    expect(entries.filter((e) => e.action === "sign_in.verify" && e.outcome === "failed")).toHaveLength(7);
    expect(entries.some((e) => e.action === "sign_in.start" && e.outcome === "failed")).toBe(true);
    // Codes and tokens are stored only as hashes.
    expect(JSON.stringify(db.prepare("SELECT * FROM staff_sessions").all())).not.toContain(token);
  });
});

describe("least privilege", () => {
  it("each role reaches only what it is allowed, and refusals are audited", async () => {
    for (const s of DEMO_STAFF) {
      const token = await staffSignIn(s.email);
      for (const [path, permission] of [["/admin/overview", "overview.view"], ["/admin/reviews", "reviews.view"], ["/admin/audit", "audit.view"], ["/admin/staff", "staff.view"]] as const) {
        const allowed = (PERMISSIONS[permission] as readonly string[]).includes(s.role);
        expect((await call("GET", path, undefined, token)).status, `${s.role} ${path}`).toBe(allowed ? 200 : 403);
      }
    }
    expect(DEMO_STAFF.map((s) => s.role)).toEqual([...STAFF_ROLES]);
    const denied = db.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE outcome = 'denied'").get() as { n: number };
    expect(denied.n).toBeGreaterThan(10);
  });

  it("no admin route moves money, changes a payment or touches credentials", async () => {
    const token = await staffSignIn("super.admin@staff.demo");
    for (const path of ["/admin/transactions", "/admin/transfers", "/admin/users/u/pin", "/admin/users/u/impersonate", "/admin/accounts/a/credentials", "/admin/refunds"]) {
      for (const method of ["GET", "POST"]) expect((await call(method, path, {}, token)).status).toBe(404);
    }
    // Permissions are a closed list: everything is "view" except recording a review decision, working on support
    // cases, the compliance register, feature switches, service notices and staff access; none moves money.
    for (const p of Object.keys(PERMISSIONS)) expect(["reviews.decide", "cases.manage", "compliance.manage", "flags.manage", "notices.manage", "staff.manage"].includes(p) || p.endsWith(".view"), p).toBe(true);
    expect(Object.keys(PERMISSIONS).join(" ")).not.toMatch(/transfer|send|pin|password|credential|impersonat|refund|reverse/i);
  });
});

describe("the review queue", () => {
  it("a fraud analyst sees masked details, decides once with a reason, and it's all audited", async () => {
    await flagged();
    const token = await staffSignIn("fraud.analyst@staff.demo");
    const overview = (await call("GET", "/admin/overview", undefined, token)).body.overview;
    expect(overview).toMatchObject({ openReviews: { fraud_report: 1 }, scamReportsLast7Days: 1 });
    const list = (await call("GET", "/admin/reviews", undefined, token)).body.items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "fraud_report", customer: { name: "Akua", phoneMasked: "024 ••• 3456" }, summary: { reason: "pressured", channel: "safety_screen" } });
    expect(JSON.stringify(list)).not.toContain("244123456");
    const detail = (await call("GET", `/admin/reviews/${list[0].id}`, undefined, token)).body.review;
    expect(detail.context).toMatchObject({ fraudReports: 1, pausedNow: false, signInsLast7Days: 1 });

    expect((await call("POST", `/admin/reviews/${list[0].id}/decision`, { outcome: "contacted_user", note: "" }, token)).status).toBe(400);
    expect((await call("POST", `/admin/reviews/${list[0].id}/decision`, { outcome: "pause_lifted", note: "Lift it please" }, token)).status).toBe(400);
    const decided = await call("POST", `/admin/reviews/${list[0].id}/decision`, { outcome: "contacted_user", note: "Called Akua; she was pressured by a caller. Advised her." }, token);
    expect(decided.body.review).toMatchObject({ outcome: "contacted_user" });
    expect((await call("POST", `/admin/reviews/${list[0].id}/decision`, { outcome: "no_action", note: "Changing my mind" }, token)).status).toBe(409);
    expect((await call("GET", "/admin/reviews", undefined, token, { status: "reviewed" })).body.items).toHaveLength(1);
    expect((await call("GET", "/safety", undefined, await customerSignInLater())).body.reports[0].status).toBe("reviewed");

    const auditor = await staffSignIn("auditor@staff.demo");
    const entries = (await call("GET", "/admin/audit", undefined, auditor)).body.entries as Array<{ action: string; staffName: string; detail: any; userId: string | null }>;
    const decision = entries.find((e) => e.action === "reviews.decide" && e.detail.decision);
    expect(decision).toMatchObject({ staffName: "Abena Darko", detail: { decision: "contacted_user", note: expect.stringContaining("pressured") } });
    expect(entries.some((e) => e.action === "reviews.view" && e.userId)).toBe(true);
    // An auditor can read but not decide.
    expect((await call("POST", `/admin/reviews/${list[0].id}/decision`, { outcome: "no_action", note: "Just looking" }, auditor)).status).toBe(403);
  });

  it("the audit trail can't be changed or deleted", async () => {
    await staffSignIn("auditor@staff.demo");
    expect(() => db.prepare("UPDATE admin_audit SET outcome = 'ok'").run()).toThrow(/cannot be changed/);
    expect(() => db.prepare("DELETE FROM admin_audit").run()).toThrow(/cannot be deleted/);
    expect(() => db.prepare("DELETE FROM staff").run()).toThrow(/cannot be deleted/);
  });
});

describe("masking recipients for staff", () => {
  it("shows the kind and a masked number, never the full one", () => {
    expect(maskRecipient("+233558800487")).toBe("055 ••• 0487");
    expect(maskRecipient("bank:gcb:0011223344")).toBe("bank · gcb ••• 3344");
    expect(maskRecipient("bill:ecg-prepaid:01234567890")).toBe("bill · ecg-prepaid");
    expect(maskRecipient("cash:cash_out:482913")).toBe("cash · agent 482913");
    expect(maskRecipient("ama-mensah")).toBe("saved contact");
  });
});

async function customerSignInLater() {
  later(1);
  return customerSignIn();
}
