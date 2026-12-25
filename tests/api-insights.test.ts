/** INS-001 over the API: summary, the movements behind it, and category corrections. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T15:00:00Z");
let db: Database;
let handler: Handler;
const call = async (method: string, path: string, body?: unknown, query: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query, headers: user ? { authorization: user } : {}, body } as ApiRequest)) as { status: number; body: any };

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => (r.headers.authorization as string | undefined) ?? null, { now: () => clock }).handler;
});

describe("summary", () => {
  it("this month from the demo history", async () => {
    const r = await call("GET", "/insights/summary", undefined, { period: "month" });
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ money_out_minor: cedis(3_284), money_in_minor: 0 });
    expect(r.body.spending[0]).toMatchObject({ category: "shopping", amount_minor: cedis(1_035) });
    expect(r.body.unusual[0]).toMatchObject({ kind: "large_payment", name: "Melcom" });
    expect(r.body.gaps.map((g: any) => g.kind)).toEqual(["pending", "failed", "demo"]);
  });
  it("refuses an unknown period, needs sign-in, and is empty for someone with no records", async () => {
    expect((await call("GET", "/insights/summary", undefined, { period: "year" })).status).toBe(400);
    expect((await call("GET", "/insights/summary", undefined, {}, null)).status).toBe(401);
    const empty = await call("GET", "/insights/summary", undefined, {}, "other");
    expect(empty.body.gaps).toEqual([{ kind: "no_records" }]);
  });
  it("money received through the dev server is counted", async () => {
    await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(75) });
    const r = await call("GET", "/insights/summary", undefined, { period: "month" });
    expect(r.body.totals.money_in_minor).toBe(cedis(75));
  });
});

describe("payments made in the app", () => {
  it("count as soon as they succeed, as the right category, with their fee", async () => {
    const before = (await call("GET", "/insights/summary", undefined, { period: "month" })).body;
    const headers = { authorization: DEMO_USER, "idempotency-key": "insights-bill-0001" };
    const prepared = (await handler({ method: "POST", path: "/bills/prepare", query: {}, headers, body: { source_account_id: "mtn-momo-main", biller_id: "dstv", reference: "7012345678", amount_minor: cedis(50) } } as ApiRequest)) as any;
    const id = prepared.body.id;
    let list = (await call("GET", "/insights/movements", undefined, { period: "month" })).body.movements;
    // Prepared but never sent: not history yet.
    expect(list.some((m: any) => m.id === `tx-${id}`)).toBe(false);
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: prepared.body.amount_minor, fee_minor: prepared.body.fee_minor });
    await call("POST", `/transactions/${id}/authorise`);
    await call("POST", `/dev/transactions/${id}/approve`);
    await call("POST", `/dev/transactions/${id}/next-outcome`, { outcome: "successful" });
    await call("POST", `/transactions/${id}/submit`);
    list = (await call("GET", "/insights/movements", undefined, { period: "month" })).body.movements;
    expect(list.find((m: any) => m.id === `tx-${id}`)).toMatchObject({ counterparty: "DStv", category: "utilities", status: "done", demo: false });
    const after = (await call("GET", "/insights/summary", undefined, { period: "month" })).body;
    expect(after.totals.money_out_minor - before.totals.money_out_minor).toBe(cedis(50));
  });
});

describe("corrections", () => {
  it("change a payment's category, and can be undone", async () => {
    const list = (await call("GET", "/insights/movements", undefined, { period: "month" })).body.movements;
    const mother = list.find((m: any) => m.counterparty === "Maame Esi Mensah (mother)");
    expect(mother).toMatchObject({ category: "people", corrected: false, demo: true });
    const r = await call("PUT", `/insights/movements/${mother.id}/category`, { category: "food" });
    expect(r.body).toMatchObject({ category: "food", rule_category: "people", corrected: true });
    const s = (await call("GET", "/insights/summary", undefined, { period: "month" })).body;
    expect(s.spending.find((c: any) => c.category === "food").amount_minor).toBe(cedis(300));
    expect((await call("PUT", `/insights/movements/${mother.id}/category`, { category: "income" })).status).toBe(400);
    expect((await call("PUT", `/insights/movements/${mother.id}/category`, { category: null })).body).toMatchObject({ category: "people", corrected: false });
    expect((await call("PUT", "/insights/movements/nope/category", { category: "food" })).status).toBe(404);
  });
  it("one person's corrections don't touch another's records", async () => {
    const id = (await call("GET", "/insights/movements", undefined, { period: "month" })).body.movements[0].id;
    expect((await call("PUT", `/insights/movements/${id}/category`, { category: "food" }, {}, "other")).status).toBe(404);
  });
  it("statement lines can't be changed or deleted", () => {
    expect(() => db.prepare("UPDATE statement_lines SET amount_minor = 1").run()).toThrow(/cannot be changed/);
    expect(() => db.prepare("DELETE FROM statement_lines").run()).toThrow(/cannot be deleted/);
  });
});

describe("monthly budgets per category", () => {
  it("set, shown against this month's spending (same numbers as the summary), changed and removed", async () => {
    const set = await call("PUT", "/insights/budgets/shopping", { max_minor: cedis(1_000) });
    expect(set.body.budget).toEqual({ category: "shopping", max_minor: cedis(1_000), spent_minor: cedis(1_035) });
    await call("PUT", "/insights/budgets/food", { max_minor: cedis(300) });
    await call("PUT", "/insights/budgets/shopping", { max_minor: cedis(1_500) });
    const list = (await call("GET", "/insights/budgets")).body.budgets;
    expect(list.map((b: any) => [b.category, b.max_minor])).toEqual([["food", cedis(300)], ["shopping", cedis(1_500)]]);
    expect((await call("PUT", "/insights/budgets/income", { max_minor: 100 })).status).toBe(400);
    expect((await call("PUT", "/insights/budgets/savings", { max_minor: 100 })).status).toBe(400);
    expect((await call("GET", "/insights/budgets", undefined, {}, "other")).body.budgets).toEqual([]);
    expect((await call("DELETE", "/insights/budgets/food")).body).toEqual({ removed: true });
    expect((await call("DELETE", "/insights/budgets/food")).status).toBe(404);
  });
});
