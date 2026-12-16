/** BIZ-001 employee permissions over the API: the server checks the role on every request. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { DEMO_STAFF } from "../src/business-demo.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T15:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, user: string | null = DEMO_USER, extra: Record<string, string> = {}) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };
const key = () => ({ "idempotency-key": `staff-key-${String(++keys).padStart(4, "0")}` });
const sale = { kind: "sale", amount_minor: 2_500, category: "goods", method: "cash", note: "Bread", occurred_on: "2026-12-16" };

/** A user who signed in with this number. */
function userWithPhone(id: string, phoneE164: string) {
  new AccountRepository(db).addUser({ id, displayName: id, preferredLanguage: "en" }, clock);
  db.prepare("UPDATE users SET phone_e164 = ? WHERE id = ?").run(phoneE164, id);
}

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  userWithPhone("kofi", DEMO_STAFF.phoneE164);
  userWithPhone("yaa", "+233277001122");
  handler = createDevServer(db, (r) => (r.headers.authorization as string | undefined) ?? null, { now: () => clock }).handler;
});

describe("the owner's staff list", () => {
  it("lists the demo Sales clerk with the number in local form", async () => {
    const r = await call("GET", "/business/members");
    expect(r.body.members).toEqual([expect.objectContaining({ name: DEMO_STAFF.name, phone: "020 555 0100", role: "clerk", removed_at: null })]);
  });

  it("adds someone by phone and role, and refuses duplicates and the owner's own number", async () => {
    const made = await call("POST", "/business/members", { name: "Yaa", phone: "027 700 1122", role: "clerk" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ name: "Yaa", phone: "027 700 1122", role: "clerk" });
    expect((await call("POST", "/business/members", { name: "Yaa again", phone: "0277001122", role: "clerk" })).body.error).toBe("duplicate_staff");
    expect((await call("POST", "/business/members", { name: "Me", phone: "024 412 3456", role: "clerk" })).body.error).toBe("own_number");
    expect((await call("POST", "/business/members", { name: "Boss", phone: "0244000000", role: "owner" })).status).toBe(400);
  });

  it("refuses a number that is already staff of another business", async () => {
    userWithPhone("owner2", "+233501234567");
    await call("PUT", "/business/profile", { name: "Second shop", trade: null }, "owner2");
    const r = await call("POST", "/business/members", { name: "Kofi", phone: DEMO_STAFF.phoneE164, role: "clerk" }, "owner2");
    expect(r).toMatchObject({ status: 409, body: { error: "staff_elsewhere" } });
  });
});

describe("a Sales clerk", () => {
  it("sees the business and their own role, not the owner's other staff", async () => {
    const r = await call("GET", "/business/profile", undefined, "kofi");
    expect(r.body).toMatchObject({ role: "clerk", profile: { name: "Akua's Provisions (demo)" }, staff: { name: DEMO_STAFF.name, role: "clerk" } });
  });

  it("records sales and expenses, marked with who recorded them", async () => {
    const r = await call("POST", "/business/entries", sale, "kofi", key());
    expect(r.status).toBe(201);
    expect(r.body.recorded_by_name).toBe(DEMO_STAFF.name);
    const owner = await call("GET", "/business/entries");
    expect(owner.body.entries.find((e: any) => e.id === r.body.id)).toMatchObject({ recorded_by: r.body.recorded_by, recorded_by_name: DEMO_STAFF.name });
  });

  it("sees only the records they made", async () => {
    await call("POST", "/business/entries", sale, "kofi", key());
    const mine = (await call("GET", "/business/entries", undefined, "kofi")).body.entries;
    expect(mine).toHaveLength(3);
    expect(mine.every((e: any) => e.recorded_by_name === DEMO_STAFF.name)).toBe(true);
    const all = (await call("GET", "/business/entries")).body.entries;
    expect(all.length).toBeGreaterThan(20);
  });

  it("can't see totals, invoices, customers, receipts or staff, or cancel or rename", async () => {
    const entry = (await call("GET", "/business/entries", undefined, "kofi")).body.entries[0];
    const refused = [
      await call("GET", "/business/summary", undefined, "kofi"),
      await call("GET", "/business/invoices", undefined, "kofi"),
      await call("GET", "/business/customers", undefined, "kofi"),
      await call("POST", "/business/customers", { name: "Someone", phone: null }, "kofi"),
      await call("GET", "/business/members", undefined, "kofi"),
      await call("POST", "/business/members", { name: "Friend", phone: "0277001122", role: "clerk" }, "kofi"),
      await call("POST", `/business/entries/${entry.id}/void`, { reason: "Wrong amount" }, "kofi"),
      await call("GET", "/business/receipts/DEMO-BIZ-PAY-1", undefined, "kofi"),
      await call("PUT", "/business/profile", { name: "Kofi's shop", trade: null }, "kofi"),
    ];
    for (const r of refused) expect(r).toMatchObject({ status: 403, body: { error: "owner_only" } });
  });

  it("can't reuse another person's request key to see their record", async () => {
    const k = key();
    await call("POST", "/business/entries", sale, DEMO_USER, k);
    expect((await call("POST", "/business/entries", sale, "kofi", k)).status).toBe(409);
  });

  it("loses access as soon as the owner removes them; their records stay", async () => {
    const id = (await call("GET", "/business/members")).body.members[0].id;
    const removed = await call("POST", `/business/members/${id}/remove`, {});
    expect(removed.body.removed_at).toBe(clock.toISOString());
    expect((await call("POST", "/business/entries", sale, "kofi", key())).status).toBe(404);
    expect((await call("GET", "/business/profile", undefined, "kofi")).body).toEqual({ profile: null, role: null, staff: null });
    const all = (await call("GET", "/business/entries")).body.entries;
    expect(all.filter((e: any) => e.recorded_by_name === DEMO_STAFF.name)).toHaveLength(2);
    expect((await call("POST", `/business/members/${id}/remove`, {})).status).toBe(409);
  });

  it("someone not on any staff list has no business", async () => {
    expect((await call("GET", "/business/entries", undefined, "yaa")).status).toBe(404);
  });
});

describe("the database", () => {
  it("won't change or delete staff, or change who recorded a record", () => {
    expect(() => db.prepare("UPDATE business_members SET name = 'X'").run()).toThrow(/only be removed/);
    expect(() => db.prepare("DELETE FROM business_members").run()).toThrow(/cannot be deleted/);
    expect(() => db.prepare("UPDATE business_entries SET created_by = NULL WHERE created_by IS NOT NULL").run()).toThrow(/only be cancelled/);
  });
});
