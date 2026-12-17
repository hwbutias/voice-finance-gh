/** Fixes from the security review (December 2026). */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, TransactionRepository, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import { LOCK_AFTER_WRONG, MAX_CODES_PER_DAY, sessionAuthenticator } from "../src/server/auth.js";
import { STAFF_LOCK_AFTER_WRONG } from "../src/server/admin.js";
import { createDevServer, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { createPaymentsApi } from "../src/server/payments.js";

let clock: Date;
let db: Database;
let handler: Handler;
const CODE = "123456";
const call = async (method: string, path: string, body?: unknown, token?: string) =>
  (await handler({ method, path, query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };
const later = (ms: number) => (clock = new Date(clock.getTime() + ms));

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, sessionAuthenticator(db, () => clock), { now: () => clock, newCode: () => CODE }).handler;
});

describe("customer sign-in codes can't be guessed by asking for new ones", () => {
  const phone = "055 880 0487";
  const guessWrong = async (n: number) => {
    for (let i = 0; i < n; i++) {
      if (i % 5 === 0) {
        later(31_000);
        expect((await call("POST", "/auth/register", { phone })).status).toBe(202); // a fresh code resets its own 5 tries...
      }
      expect((await call("POST", "/auth/verify", { phone, code: "000000" })).status).toBe(401);
    }
  };

  it("after 10 wrong codes in an hour the number is paused, even with the right code; an hour later it works", async () => {
    await guessWrong(LOCK_AFTER_WRONG);
    later(31_000);
    expect((await call("POST", "/auth/register", { phone })).body.error).toBe("locked"); // ...but not the count
    expect((await call("POST", "/auth/verify", { phone, code: CODE })).body.error).toBe("locked");
    later(60 * 60_000);
    expect((await call("POST", "/auth/register", { phone })).status).toBe(202);
    expect((await call("POST", "/auth/verify", { phone, code: CODE })).status).toBe(200);
  });

  it("a number gets at most 10 codes a day", async () => {
    for (let i = 0; i < MAX_CODES_PER_DAY; i++) {
      later(31_000);
      expect((await call("POST", "/auth/register", { phone })).status).toBe(202);
    }
    later(31_000);
    expect((await call("POST", "/auth/register", { phone })).body.error).toBe("too_many_codes");
    expect((await call("POST", "/auth/register", { phone: "024 412 3456" })).status).toBe(202); // other numbers unaffected
    later(24 * 60 * 60_000);
    expect((await call("POST", "/auth/register", { phone })).status).toBe(202);
  });
});

describe("staff sign-in", () => {
  const email = "fraud.analyst@staff.demo";

  it("asking twice quickly looks the same as an unknown email, so it can't reveal who is staff", async () => {
    expect((await call("POST", "/admin/auth/start", { email })).body).toEqual({ sent: true, demo_code: CODE });
    const again = await call("POST", "/admin/auth/start", { email });
    const stranger = await call("POST", "/admin/auth/start", { email: "nobody@example.com" });
    expect([again.status, again.body]).toEqual([stranger.status, stranger.body]);
    expect((await call("POST", "/admin/auth/verify", { email, code: CODE })).status).toBe(200); // the first code still works
  });

  it("wrong codes count across new codes: 10 in an hour locks staff sign-in for that person", async () => {
    for (let i = 0; i < STAFF_LOCK_AFTER_WRONG; i++) {
      if (i % 5 === 0) {
        later(31_000);
        await call("POST", "/admin/auth/start", { email });
      }
      expect((await call("POST", "/admin/auth/verify", { email, code: "000000" })).status).toBe(401);
    }
    later(31_000);
    expect((await call("POST", "/admin/auth/start", { email })).body).toEqual({ sent: true }); // no new code is issued
    expect((await call("POST", "/admin/auth/verify", { email, code: CODE })).body.error).toBe("too_many_attempts");
    later(60 * 60_000);
    expect((await call("POST", "/admin/auth/start", { email })).body.demo_code).toBe(CODE);
    expect((await call("POST", "/admin/auth/verify", { email, code: CODE })).status).toBe(200);
  });
});

describe("a payment is never sent twice by two requests at once", () => {
  it("a second submit (or authorise) while the first is with the provider is refused; the provider is called once", async () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const pdb = openDatabase();
    const accounts = new AccountRepository(pdb);
    accounts.addUser({ id: "u1", displayName: "Akua", preferredLanguage: "en" }, now);
    accounts.linkAccount({ id: "acc", userId: "u1", providerId: "telecel-cash", kind: "mobile_money", displayName: "T", identifierMasked: "020 ••• 4321", providerAccountRef: "telecel-cash-main" }, now);
    const mock = new MockProvider(DEMO_PROVIDERS.find((p) => p.providerId === "telecel-cash")!);
    // A provider that does NOT protect against repeats, and is slow: the server must.
    let submits = 0;
    let prompts = 0;
    const careless = Object.create(mock) as MockProvider;
    careless.submitTransaction = async (id, auth) => {
      submits++;
      await new Promise((r) => setTimeout(r, 20));
      return mock.submitTransaction(id, auth);
    };
    careless.initiateAuthorisation = async (req) => {
      prompts++;
      await new Promise((r) => setTimeout(r, 20));
      return mock.initiateAuthorisation(req);
    };
    const api = createPaymentsApi({ db: pdb, providers: { "telecel-cash": careless }, authenticate: () => "u1", now: () => now });
    const req = (method: string, path: string, body?: unknown, key?: string) =>
      api({ method, path, query: {}, headers: { authorization: "Bearer x", ...(key ? { "idempotency-key": key } : {}) }, body }) as Promise<{ status: number; body: any }>;

    const p = await req("POST", "/transactions/prepare", { source_account_id: "acc", recipient_phone: "0558800487", amount_minor: cedis(100) }, "key-race-000001");
    await req("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor });
    const twoPrompts = await Promise.all([req("POST", `/transactions/${p.body.id}/authorise`), req("POST", `/transactions/${p.body.id}/authorise`)]);
    expect(twoPrompts.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(prompts).toBe(1);

    mock.approveAuthorisation(new TransactionRepository(pdb).getContext(p.body.id)!.authorisationId!);
    const two = await Promise.all([req("POST", `/transactions/${p.body.id}/submit`), req("POST", `/transactions/${p.body.id}/submit`)]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(two.find((r) => r.status === 409)!.body.error).toBe("in_progress");
    expect(submits).toBe(1);
    // Afterwards a repeat just reports the result.
    expect((await req("POST", `/transactions/${p.body.id}/submit`)).body.status).toBe("successful");
    expect(submits).toBe(1);
  });
});
