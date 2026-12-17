/** ADMIN-001 part 3b: feature switches, service notices, compliance records and staff management. */
import { beforeEach, describe, expect, it } from "vitest";
import { noticeProblem } from "../src/admin/controls.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { createDemoInterpreter } from "../src/server/demo-interpreter.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
const CODE = "123456";
const CUSTOMER = "customer-token-0123456789abcdef0123";

const call = async (method: string, path: string, body?: unknown, token?: string, query: Record<string, string> = {}) =>
  (await handler({ method, path, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${CUSTOMER}` ? DEMO_USER : null), { now: () => clock, newCode: () => CODE, interpreter: createDemoInterpreter() }).handler;
});

async function staff(email: string) {
  clock = new Date(clock.getTime() + 60_000); // past the resend wait
  await call("POST", "/admin/auth/start", { email });
  return (await call("POST", "/admin/auth/verify", { email, code: CODE })).body.token as string;
}
const auditActions = () => (db.prepare("SELECT action || ':' || outcome AS a FROM admin_audit ORDER BY id").all() as Array<{ a: string }>).map((r) => r.a);

describe("feature switches", () => {
  it("technical staff switch a feature off and on, with a reason; customers are refused only what's off", async () => {
    const tech = await staff("technical@staff.demo");
    const flags = (await call("GET", "/admin/flags", undefined, tech)).body.flags;
    expect(flags.find((f: any) => f.key === "assistant")).toMatchObject({ on: true, locked: null });
    expect(flags.find((f: any) => f.key === "live_provider_connections")).toMatchObject({ on: false, locked: expect.stringContaining("provider") });

    expect((await call("POST", "/admin/flags/assistant", { on: false, reason: "no" }, tech)).status).toBe(400); // reason too short
    const off = await call("POST", "/admin/flags/assistant", { on: false, reason: "Interpreter giving wrong amounts; investigating." }, tech);
    expect(off.status).toBe(200);
    expect(off.body.history[0]).toMatchObject({ key: "assistant", on: false, by: "Nana Addo" });
    expect((await call("POST", "/admin/flags/assistant", { on: false, reason: "again, off please" }, tech)).body.error).toBe("unchanged");

    // The customer's assistant is now off; the app falls back to buttons.
    expect((await call("GET", "/assistant/status", undefined, CUSTOMER)).body).toEqual({ available: false, kind: null });
    const ask = await call("POST", "/assistant/interpret", { text: "What's my balance?" }, CUSTOMER);
    expect([ask.status, ask.body.error]).toEqual([503, "assistant_unavailable"]);
    // Other features still work.
    expect((await call("GET", "/automation/rules", undefined, CUSTOMER)).status).toBe(200);

    await call("POST", "/admin/flags/assistant", { on: true, reason: "Fixed and tested again." }, tech);
    expect((await call("POST", "/assistant/interpret", { text: "What's my balance?" }, CUSTOMER)).status).toBe(200);

    // Locked: live connections can't be switched on from the portal.
    const live = await call("POST", "/admin/flags/live_provider_connections", { on: true, reason: "Let's go live today." }, tech);
    expect([live.status, live.body.error]).toEqual([409, "locked"]);
    expect((await call("POST", "/admin/flags/no_such_thing", { on: true, reason: "Some reason here." }, tech)).status).toBe(404);
    expect(auditActions()).toEqual(expect.arrayContaining(["flags.set:ok", "flags.set:denied"]));
    expect(() => db.prepare("DELETE FROM feature_flag_changes").run()).toThrow(/cannot be deleted/);
  });

  it("bill payments and new rules can be switched off on their own", async () => {
    const admin = await staff("super.admin@staff.demo");
    await call("POST", "/admin/flags/bill_payments", { on: false, reason: "Biller outage at ECG." }, admin);
    await call("POST", "/admin/flags/new_automation_rules", { on: false, reason: "Mandate service under maintenance." }, admin);
    const bill = await call("POST", "/bills/prepare", { biller_id: "ecg-prepaid", reference: "12345678901", amount_minor: 1000, source_account_id: "mtn-momo-main" }, CUSTOMER);
    expect([bill.status, bill.body.error]).toEqual([503, "feature_off"]);
    const rule = await call("POST", "/automation/rules", {}, CUSTOMER);
    expect([rule.status, rule.body.error]).toEqual([503, "feature_off"]);
    // Reading is unaffected.
    expect((await call("GET", "/bills/billers", undefined, CUSTOMER)).status).toBe(200);
  });

  it("only technical staff and the super admin can switch; operations and auditors can look", async () => {
    for (const email of ["operations@staff.demo", "auditor@staff.demo"]) {
      const t = await staff(email);
      expect((await call("GET", "/admin/flags", undefined, t)).status).toBe(200);
      expect((await call("POST", "/admin/flags/assistant", { on: false, reason: "I want it off." }, t)).status).toBe(403);
    }
    const support = await staff("support@staff.demo");
    expect((await call("GET", "/admin/flags", undefined, support)).status).toBe(403);
  });
});

describe("service notices", () => {
  const notice = { title_en: "MTN MoMo delays", body_en: "MTN Mobile Money payments are slow this morning. Check Activity before sending again.", days: 2 };

  it("operations writes a notice, a second person publishes it, customers see it, and it can be withdrawn", async () => {
    const ops = await staff("operations@staff.demo");
    const created = await call("POST", "/admin/notices", { ...notice, provider_id: "mtn-momo" }, ops);
    expect(created.status).toBe(201);
    const id = created.body.notice.id as string;
    expect(created.body.notice).toMatchObject({ state: "draft", createdBy: { name: "Efua Mensah" } });
    // Not shown to customers yet.
    expect((await call("GET", "/notifications", undefined, CUSTOMER)).body.notices).toEqual([]);

    // The author can't publish their own notice.
    const self = await call("POST", `/admin/notices/${id}/publish`, undefined, ops);
    expect([self.status, self.body.error]).toEqual([403, "same_person"]);

    const admin = await staff("super.admin@staff.demo");
    const published = await call("POST", `/admin/notices/${id}/publish`, undefined, admin);
    expect(published.body.notice).toMatchObject({ state: "live", publishedBy: "Yaw Boateng" });
    const seen = (await call("GET", "/notifications", undefined, CUSTOMER)).body.notices;
    expect(seen).toEqual([expect.objectContaining({ id, title: { en: "MTN MoMo delays", tw: null }, provider_id: "mtn-momo" })]);
    // Words are fixed once published.
    expect(() => db.prepare("UPDATE service_notices SET body_en = 'Call 0241234567 now' WHERE id = ?").run(id)).toThrow(/keeps its words/);

    await call("POST", `/admin/notices/${id}/withdraw`, { reason: "MTN says it's fixed." }, ops);
    expect((await call("GET", "/notifications", undefined, CUSTOMER)).body.notices).toEqual([]);
    expect((await call("POST", `/admin/notices/${id}/withdraw`, { reason: "again please" }, ops)).body.error).toBe("closed");
    expect(auditActions()).toEqual(expect.arrayContaining(["notices.create:ok", "notices.publish:denied", "notices.publish:ok", "notices.withdraw:ok"]));
  });

  it("a notice ends by itself, and one for a provider reaches only its customers", async () => {
    const ops = await staff("operations@staff.demo");
    const admin = await staff("super.admin@staff.demo");
    const other = (await call("POST", "/admin/notices", { ...notice, title_en: "Bank maintenance", provider_id: "gcb-bank" }, ops)).body.notice.id;
    const all = (await call("POST", "/admin/notices", { ...notice, title_en: "For everyone", days: 1 }, ops)).body.notice.id;
    await call("POST", `/admin/notices/${other}/publish`, undefined, admin);
    await call("POST", `/admin/notices/${all}/publish`, undefined, admin);
    const linked = (db.prepare("SELECT DISTINCT provider_id FROM financial_accounts WHERE user_id = ?").all(DEMO_USER) as Array<{ provider_id: string }>).map((r) => r.provider_id);
    const titles = (await call("GET", "/notifications", undefined, CUSTOMER)).body.notices.map((x: any) => x.title.en).sort();
    expect(titles).toEqual(linked.includes("gcb-bank") ? ["Bank maintenance", "For everyone"] : ["For everyone"]);
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect((await call("GET", "/notifications", undefined, CUSTOMER)).body.notices.map((x: any) => x.title.en)).not.toContain("For everyone");
    const later = await staff("operations@staff.demo"); // staff sessions last 8 hours
    expect((await call("GET", "/admin/notices", undefined, later)).body.notices.find((x: any) => x.id === all).state).toBe("ended");
  });

  it("refuses links, phone numbers, short codes and requests for a PIN; support can read but not write", async () => {
    const ops = await staff("operations@staff.demo");
    for (const [body_en, error] of [
      ["Update your details at www.momo-help.com today please.", "has_link"],
      ["Payments are slow. Call 024 123 4567 for help today.", "has_phone_number"],
      ["Dial *170# to confirm your account details now.", "has_phone_number"],
      ["Reply with your PIN 1234 to keep your account open.", "looks_like_secret"],
    ] as const)
      expect((await call("POST", "/admin/notices", { ...notice, body_en }, ops)).body.error).toBe(error);
    expect((await call("POST", "/admin/notices", { ...notice, title_tw: "MTN MoMo kyɛ" }, ops)).status).toBe(400); // Twi title without Twi text
    expect((await call("POST", "/admin/notices", { ...notice, body_en: "We will never ask for your PIN. Payments are slow today." }, ops)).status).toBe(201);
    expect(noticeProblem("Payments to 0241234567 are slow")).toBe("has_phone_number");

    const support = await staff("support@staff.demo");
    expect((await call("GET", "/admin/notices", undefined, support)).status).toBe(200);
    expect((await call("POST", "/admin/notices", notice, support)).status).toBe(403);
  });
});

describe("compliance records", () => {
  it("compliance records progress on the register (history kept); auditors read; the report has counts only", async () => {
    const officer = await staff("compliance@staff.demo");
    const before = (await call("GET", "/admin/compliance", undefined, officer)).body;
    expect(before.register).toHaveLength(12);
    expect(before.register.find((i: any) => i.key === "data_retention")).toMatchObject({ status: "not_started", note: null });
    expect(before.consents.accounts.active).toBeGreaterThan(0);

    await call("POST", "/admin/compliance/act_843", { status: "in_progress", note: "Data protection assessment started with counsel." }, officer);
    const after = await call("POST", "/admin/compliance/act_843", { status: "waiting_on_advice", note: "Draft sent to counsel; file DP-2026-01." }, officer);
    const item = after.body.register.find((i: any) => i.key === "act_843");
    expect(item).toMatchObject({ status: "waiting_on_advice", updatedBy: "Kwabena Owusu" });
    expect(item.history.map((h: any) => h.status)).toEqual(["waiting_on_advice", "in_progress"]);
    expect((await call("POST", "/admin/compliance/act_843", { status: "documented", note: "Customer's OTP 123456 was in the file" }, officer)).body.error).toBe("looks_like_secret");
    expect((await call("POST", "/admin/compliance/made_up", { status: "documented", note: "Something here." }, officer)).status).toBe(404);

    const report = await call("GET", "/admin/compliance/report", undefined, officer, { from: "2026-12-01", to: "2026-12-17" });
    expect(report.status).toBe(200);
    expect(Object.keys(report.body.report)).toEqual(["from", "to", "payments", "complaints", "fraud", "staff"]);
    expect(JSON.stringify(report.body.report)).not.toMatch(/\+233|Akua|Kofi/);
    expect((await call("GET", "/admin/compliance/report", undefined, officer, { from: "2026-12-17", to: "2026-12-01" })).body.error).toBe("invalid_period");

    const auditor = await staff("auditor@staff.demo");
    expect((await call("GET", "/admin/compliance", undefined, auditor)).status).toBe(200);
    expect((await call("POST", "/admin/compliance/kyc", { status: "documented", note: "Looks fine to me." }, auditor)).status).toBe(403);
    const finance = await staff("finance@staff.demo");
    expect((await call("GET", "/admin/compliance", undefined, finance)).status).toBe(403);
    expect(() => db.prepare("UPDATE compliance_item_history SET note = 'x'").run()).toThrow(/cannot be changed/);
  });
});

describe("staff management", () => {
  it("the super admin adds staff, changes a role and disables access; sessions end at once", async () => {
    const admin = await staff("super.admin@staff.demo");
    const added = await call("POST", "/admin/staff", { email: "Ama.Support@staff.demo", name: "Ama Serwaa", role: "support", reason: "New support hire, December." }, admin);
    expect(added.status).toBe(201);
    const ama = added.body.staff.find((s: any) => s.email === "ama.support@staff.demo");
    expect(ama).toMatchObject({ role: "support", disabled_at: null });
    expect((await call("POST", "/admin/staff", { email: "ama.support@staff.demo", name: "Again", role: "support", reason: "Adding her again." }, admin)).body.error).toBe("email_taken");

    // The new person can sign in, with only their role's permissions.
    const amaToken = await staff("ama.support@staff.demo");
    expect((await call("GET", "/admin/me", undefined, amaToken)).body.staff.role).toBe("support");

    // A new role takes effect at once: the old session ends.
    await call("POST", `/admin/staff/${ama.id}/role`, { role: "operations", reason: "Moved to the operations team." }, admin);
    expect((await call("GET", "/admin/me", undefined, amaToken)).status).toBe(401);
    const again = await staff("ama.support@staff.demo");
    expect((await call("GET", "/admin/me", undefined, again)).body.staff.role).toBe("operations");

    const disabled = await call("POST", `/admin/staff/${ama.id}/disable`, { reason: "Left the company." }, admin);
    expect(disabled.body.history.map((h: any) => h.change)).toEqual(["disabled", "role", "added"]);
    expect((await call("GET", "/admin/me", undefined, again)).status).toBe(401);
    clock = new Date(clock.getTime() + 60_000);
    await call("POST", "/admin/auth/start", { email: "ama.support@staff.demo" });
    expect((await call("POST", "/admin/auth/verify", { email: "ama.support@staff.demo", code: CODE })).status).not.toBe(200);
    await call("POST", `/admin/staff/${ama.id}/enable`, { reason: "Rehired in January." }, admin);
    expect((await call("GET", "/admin/me", undefined, await staff("ama.support@staff.demo"))).status).toBe(200);
    expect(() => db.prepare("DELETE FROM staff_changes").run()).toThrow(/cannot be deleted/);
  });

  it("no one changes their own access, a super admin can hand over, and only the super admin manages staff", async () => {
    const admin = await staff("super.admin@staff.demo");
    const me = (await call("GET", "/admin/me", undefined, admin)).body.staff.id;
    expect((await call("POST", `/admin/staff/${me}/disable`, { reason: "Testing myself." }, admin)).body.error).toBe("yourself");
    expect((await call("POST", `/admin/staff/${me}/role`, { role: "auditor", reason: "Testing myself." }, admin)).body.error).toBe("yourself");

    // Handing over: a second super admin can change the first one's role (the "last super admin"
    // rule is a backstop: a lone super admin could only reach themselves, which is refused anyway).
    await call("POST", "/admin/staff", { email: "second.admin@staff.demo", name: "Second Admin", role: "super_admin", reason: "Handing over the role." }, admin);
    const second = await staff("second.admin@staff.demo");
    expect((await call("POST", `/admin/staff/${me}/role`, { role: "auditor", reason: "Handing over the role." }, second)).status).toBe(200);
    expect((await call("GET", "/admin/me", undefined, admin)).status).toBe(401);

    for (const email of ["auditor@staff.demo", "operations@staff.demo"]) {
      const t = await staff(email);
      expect((await call("GET", "/admin/staff", undefined, t)).status).toBe(email.startsWith("auditor") ? 200 : 403);
      expect((await call("POST", "/admin/staff", { email: "x@staff.demo", name: "X", role: "super_admin", reason: "Give me power." }, t)).status).toBe(403);
    }
  });
});
