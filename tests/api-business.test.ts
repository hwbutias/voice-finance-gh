/** Business records (BIZ-001 part 1): profile, sales and expenses, summary. The owner's own only. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

// Wednesday 16 December 2026.
const clock = new Date("2026-12-16T15:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER, query: Record<string, string> = {}) =>
  (await handler({ method, path, query, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };
const key = () => ({ "idempotency-key": `biz-key-${String(++keys).padStart(4, "0")}` });
const sale = { kind: "sale", amount_minor: cedis(250), category: "goods", method: "momo", note: "Two cartons of milk", occurred_on: "2026-12-16" };

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("business profile", () => {
  it("the demo user has a demo business", async () => {
    const r = await call("GET", "/business/profile");
    expect(r.body.profile).toMatchObject({ name: "Akua's Provisions (demo)", trade: "Provisions shop" });
  });

  it("a new user sets one up, then renames it", async () => {
    expect((await call("GET", "/business/profile", undefined, {}, "other")).body).toEqual({ profile: null, role: null, staff: null });
    expect((await call("GET", "/business/summary", undefined, {}, "other")).body.error).toBe("no_business");
    const created = await call("PUT", "/business/profile", { name: " Kwame  Tailoring ", trade: "Tailor" }, {}, "other");
    expect(created.status).toBe(201);
    expect(created.body.profile).toMatchObject({ name: "Kwame Tailoring", trade: "Tailor" });
    const renamed = await call("PUT", "/business/profile", { name: "Kwame's Tailoring", trade: null }, {}, "other");
    expect(renamed.status).toBe(200);
    expect(renamed.body.profile).toMatchObject({ id: created.body.profile.id, name: "Kwame's Tailoring", trade: null });
  });

  it("checks the name and needs sign-in", async () => {
    expect((await call("PUT", "/business/profile", { name: "K", trade: null }, {}, "other")).body.error).toBe("invalid_name");
    expect((await call("GET", "/business/profile", undefined, {}, null)).status).toBe(401);
  });
});

describe("recording sales and expenses", () => {
  it("records a sale once, even if the request is repeated", async () => {
    const k = key();
    const first = await call("POST", "/business/entries", sale, k);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ kind: "sale", amount_minor: cedis(250), note: "Two cartons of milk", voided_at: null });
    const again = await call("POST", "/business/entries", sale, k);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: first.body.id, replayed: true });
    const conflict = await call("POST", "/business/entries", { ...sale, amount_minor: cedis(25) }, k);
    expect(conflict.body.error).toBe("idempotency_conflict");
    const today = await call("GET", "/business/entries", undefined, {}, DEMO_USER, { from: "2026-12-16", to: "2026-12-16" });
    expect(today.body.entries.filter((e: any) => e.id === first.body.id)).toHaveLength(1);
  });

  it("needs a key and refuses wrong categories and future dates", async () => {
    expect((await call("POST", "/business/entries", sale)).body.error).toBe("idempotency_key_required");
    expect((await call("POST", "/business/entries", { ...sale, category: "rent" }, key())).body.error).toBe("invalid_category");
    expect((await call("POST", "/business/entries", { ...sale, occurred_on: "2026-12-17" }, key())).body.error).toBe("future_date");
    expect((await call("POST", "/business/entries", { ...sale, amount_minor: 0 }, key())).status).toBe(400);
  });

  it("a record can be cancelled once with a reason, and is never deleted", async () => {
    const made = await call("POST", "/business/entries", sale, key());
    const voided = await call("POST", `/business/entries/${made.body.id}/void`, { reason: "Customer returned it" });
    expect(voided.body).toMatchObject({ id: made.body.id, void_reason: "Customer returned it" });
    expect((await call("POST", `/business/entries/${made.body.id}/void`, { reason: "again please" })).body.error).toBe("already_voided");
    expect((await call("POST", "/business/entries/nope/void", { reason: "wrong one" })).status).toBe(404);
    // The database refuses changes and deletion too.
    expect(() => db.prepare("UPDATE business_entries SET amount_minor = 1 WHERE id = ?").run(made.body.id)).toThrow(/cancelled, not changed/);
    expect(() => db.prepare("DELETE FROM business_entries WHERE id = ?").run(made.body.id)).toThrow(/cannot be deleted/);
  });

  it("another user can't see or cancel the demo business's records", async () => {
    const made = await call("POST", "/business/entries", sale, key());
    await call("PUT", "/business/profile", { name: "Kwame Tailoring", trade: null }, {}, "other");
    expect((await call("GET", "/business/entries", undefined, {}, "other")).body.entries).toEqual([]);
    expect((await call("POST", `/business/entries/${made.body.id}/void`, { reason: "not mine" }, {}, "other")).status).toBe(404);
  });
});

describe("GET /business/summary", () => {
  it("today: demo sales and expenses, and money in minus money out", async () => {
    const r = await call("GET", "/business/summary", undefined, {}, DEMO_USER, { period: "today" });
    expect(r.body).toMatchObject({ from: "2026-12-16", to: "2026-12-16", sales_minor: cedis(180), expenses_minor: cedis(15), recorded_net_minor: cedis(165), gaps: [] });
  });

  it("this week says which days had nothing recorded and counts the cancelled record", async () => {
    const r = await call("GET", "/business/summary", undefined, {}, DEMO_USER, { period: "week" });
    expect(r.body.from).toBe("2026-12-14");
    expect(r.body.gaps).toEqual([]);
    const month = await call("GET", "/business/summary", undefined, {}, DEMO_USER, { period: "month" });
    // 1, 2 and 9 December had nothing recorded; one sale was cancelled on 13 December.
    expect(month.body.gaps).toEqual([
      { kind: "days_without_records", days: 3 },
      { kind: "cancelled", count: 1 },
    ]);
    expect(month.body.expenses_by_category[0]).toEqual({ category: "stock", amount_minor: cedis(1_650) });
    expect(month.body.recorded_net_minor).toBe(month.body.sales_minor - month.body.expenses_minor);
  });

  it("a business with only sales is warned that expenses are missing", async () => {
    await call("PUT", "/business/profile", { name: "Kwame Tailoring", trade: null }, {}, "other");
    await call("POST", "/business/entries", { ...sale, category: "services" }, key(), "other");
    const r = await call("GET", "/business/summary", undefined, {}, "other", { period: "today" });
    expect(r.body).toMatchObject({ recorded_net_minor: cedis(250), gaps: [{ kind: "no_expenses" }] });
  });

  it("refuses a bad period", async () => {
    expect((await call("GET", "/business/summary", undefined, {}, DEMO_USER, { period: "year" })).status).toBe(400);
    expect((await call("GET", "/business/summary", undefined, {}, DEMO_USER, { from: "2026-12-16", to: "2026-12-01" })).status).toBe(400);
  });
});
