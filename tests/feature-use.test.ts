/** Decision 11 (pricing): free during the pilot, counting which feature areas are used (counts only). */
import { beforeEach, describe, expect, it } from "vitest";
import { closeAccount, featureUseSummary, openDatabase, recordFeatureUse, type Database } from "../src/db/index.js";
import { runRetention } from "../src/db/retention.js";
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
  clock = new Date("2026-12-18T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${CUSTOMER}` ? DEMO_USER : null), { now: () => clock, newCode: () => CODE }).handler;
});

const rows = () => db.prepare("SELECT user_id, day, area, count FROM feature_use ORDER BY area").all();

describe("POST /usage", () => {
  it("counts one use per call, per area and day, for the signed-in user only", async () => {
    expect((await call("POST", "/usage", { area: "insights" })).status).toBe(401);
    for (let i = 0; i < 3; i++) expect((await call("POST", "/usage", { area: "insights" }, CUSTOMER)).body).toEqual({ counted: true });
    await call("POST", "/usage", { area: "voice_twi" }, CUSTOMER);
    expect(rows()).toEqual([
      { user_id: DEMO_USER, day: "2026-12-18", area: "insights", count: 3 },
      { user_id: DEMO_USER, day: "2026-12-18", area: "voice_twi", count: 1 },
    ]);
  });

  it("accepts only known areas and nothing else in the body", async () => {
    expect((await call("POST", "/usage", { area: "payments_to_ama" }, CUSTOMER)).status).toBe(400);
    expect((await call("POST", "/usage", { area: "bills", amount: 500 }, CUSTOMER)).status).toBe(400);
    expect(rows()).toEqual([]);
  });
});

describe("feature use totals", () => {
  it("gives staff totals per area over the period, never one customer's rows", async () => {
    db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u2', 'B', ?)").run(clock.toISOString());
    recordFeatureUse(db, DEMO_USER, "bills", clock);
    recordFeatureUse(db, DEMO_USER, "bills", clock);
    recordFeatureUse(db, "u2", "bills", clock);
    recordFeatureUse(db, "u2", "agent", new Date("2026-10-01T10:00:00Z")); // outside 30 days
    const s = featureUseSummary(db, clock, 30);
    expect(s.accounts).toBe(2);
    expect(s.areas[0]).toEqual({ area: "bills", accounts: 2, uses: 3 });
    expect(s.areas.find((a) => a.area === "agent")).toEqual({ area: "agent", accounts: 0, uses: 0 });
    expect(featureUseSummary(db, clock, 90).areas.find((a) => a.area === "agent")?.accounts).toBe(1);
    expect(JSON.stringify(s)).not.toContain(DEMO_USER);

    await call("POST", "/admin/auth/start", { email: "technical@staff.demo" });
    const token = (await call("POST", "/admin/auth/verify", { email: "technical@staff.demo", code: CODE })).body.token as string;
    const answer = await call("GET", "/admin/analytics", undefined, token, { days: "7" });
    expect(answer.body.featureUse.areas[0]).toEqual({ area: "bills", accounts: 2, uses: 3 });
  });

  it("is deleted after 12 months, and when the account is closed", () => {
    recordFeatureUse(db, DEMO_USER, "home", new Date("2025-12-01T10:00:00Z"));
    recordFeatureUse(db, DEMO_USER, "home", clock);
    runRetention(db, clock);
    expect(rows()).toEqual([{ user_id: DEMO_USER, day: "2026-12-18", area: "home", count: 1 }]);
    closeAccount(db, DEMO_USER, clock);
    expect(rows()).toEqual([]);
  });
});
