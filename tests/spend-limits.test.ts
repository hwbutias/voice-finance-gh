/** Spending limits: checked before every payment, against real menu activity. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createSpendLimitsApi, periodStart } from "../src/server/spend-limits.js";
import { limitIn } from "../app/src/voice/limits.js";

function setup(nowIso = "2026-12-22T15:00:00Z") {
  const db = openDatabase();
  db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'A', '2026-12-01T00:00:00Z')").run();
  const add = (amount: number, status: string, at: string, kind = "send") =>
    db.prepare("INSERT INTO menu_activity (id, user_id, kind, provider, code, amount_minor, status, created_at, updated_at) VALUES (?, 'u1', ?, 'MTN MoMo', '*170#', ?, ?, ?, ?)").run(`m${Math.random()}`, kind, amount, status, at, at);
  const api = createSpendLimitsApi({ db, authenticate: () => "u1", now: () => new Date(nowIso) });
  const call = async (method: string, path: string, body?: unknown, query: Record<string, string> = {}) => (await api({ method, path, query, headers: {}, body } as ApiRequest)) as { status: number; body: any };
  return { add, call };
}

describe("spending limits", () => {
  it("a payment over the daily limit is caught; failed ones and deposits don't count", async () => {
    const { add, call } = setup();
    add(30000, "successful", "2026-12-22T08:00:00Z");
    add(10000, "started", "2026-12-22T09:00:00Z");
    add(50000, "failed", "2026-12-22T10:00:00Z");
    add(90000, "successful", "2026-12-22T11:00:00Z", "cash_in");
    add(90000, "successful", "2026-12-21T11:00:00Z"); // yesterday
    expect((await call("PUT", "/spend-limits/day", { max_minor: 50000 })).status).toBe(200);
    expect((await call("GET", "/spend-limits/check", undefined, { amount_minor: "10000" })).body.over).toBeNull();
    expect((await call("GET", "/spend-limits/check", undefined, { amount_minor: "10001" })).body.over).toEqual({ period: "day", max_minor: 50000, spent_minor: 40000 });
    expect((await call("GET", "/spend-limits")).body.limits).toEqual([{ period: "day", max_minor: 50000, spent_minor: 40000 }]);
    expect((await call("DELETE", "/spend-limits/day")).status).toBe(200);
    expect((await call("GET", "/spend-limits/check", undefined, { amount_minor: "999999" })).body.over).toBeNull();
  });
  it("weeks start on Monday (Ghana time is UTC)", () => {
    expect(periodStart("week", new Date("2026-12-22T15:00:00Z")).toISOString()).toBe("2026-12-21T00:00:00.000Z");
    expect(periodStart("month", new Date("2026-12-22T15:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
  it("understands limits said plainly", () => {
    expect(limitIn("Don't let me spend more than 500 cedis a day")).toEqual({ set: { period: "day", maxMinor: 50000 } });
    expect(limitIn("set my weekly limit to 1000")).toEqual({ set: { period: "week", maxMinor: 100000 } });
    expect(limitIn("my limits")).toEqual({ list: true });
    expect(limitIn("remove my daily limit")).toEqual({ remove: "day" });
    expect(limitIn("Send Ama 50 cedis")).toBeNull();
  });
});
