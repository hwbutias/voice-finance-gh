/** App sign-in (prototype): phone + one-time code → a session per device. */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
let code = "123456";

const call = async (method: string, path: string, body?: unknown, token?: string) =>
  (await handler({ method, path, query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, sessionAuthenticator(db, () => clock), { now: () => clock, newCode: () => code }).handler;
});

async function signIn(phone: string, device = "Test phone") {
  expect((await call("POST", "/auth/register", { phone })).status).toBe(202);
  const r = await call("POST", "/auth/verify", { phone, code, device });
  expect(r.status).toBe(200);
  return r.body as { token: string; session_id: string; user: { id: string; new_user: boolean } };
}

describe("signing in", () => {
  it("the demo number opens the demo user's data; the session works on other endpoints", async () => {
    const registered = await call("POST", "/auth/register", { phone: "024 412 3456" });
    expect(registered.body).toMatchObject({ phone_masked: "024 ••• 3456", demo_code: "123456" });
    const s = await signIn2("024 412 3456");
    expect(s.user).toMatchObject({ id: DEMO_USER, new_user: false });
    expect((await call("GET", "/accounts", undefined, s.token)).body.accounts).toHaveLength(4);
  });

  it("another number gets a new, empty profile", async () => {
    const s = await signIn("055 880 0487");
    expect(s.user.new_user).toBe(true);
    expect((await call("GET", "/accounts", undefined, s.token)).body.accounts).toEqual([]);
    // Signing in again finds the same person.
    clock = new Date(clock.getTime() + 60_000);
    expect((await signIn("0558800487")).user).toMatchObject({ id: s.user.id, new_user: false });
  });

  it("only hashes are stored", async () => {
    const s = await signIn("0558800487");
    const dump = JSON.stringify([db.prepare("SELECT * FROM sessions").all(), db.prepare("SELECT * FROM sign_in_codes").all()]);
    expect(dump).not.toContain(s.token);
    expect(dump).not.toContain(code);
  });
});

/** Register was already called: just verify. */
async function signIn2(phone: string) {
  const r = await call("POST", "/auth/verify", { phone, code });
  expect(r.status).toBe(200);
  return r.body;
}

describe("the code", () => {
  it("wrong codes count down, then lock", async () => {
    await call("POST", "/auth/register", { phone: "0558800487" });
    const first = await call("POST", "/auth/verify", { phone: "0558800487", code: "000000" });
    expect(first).toMatchObject({ status: 401, body: { error: "code_wrong", attempts_left: 4 } });
    for (let i = 0; i < 4; i++) await call("POST", "/auth/verify", { phone: "0558800487", code: "000000" });
    expect((await call("POST", "/auth/verify", { phone: "0558800487", code })).body.error).toBe("too_many_attempts");
  });

  it("expires after 5 minutes and works only once", async () => {
    await call("POST", "/auth/register", { phone: "0558800487" });
    clock = new Date(clock.getTime() + 5 * 60_000 + 1);
    expect((await call("POST", "/auth/verify", { phone: "0558800487", code })).body.error).toBe("code_expired");
    await call("POST", "/auth/register", { phone: "0558800487" });
    expect((await call("POST", "/auth/verify", { phone: "0558800487", code })).status).toBe(200);
    expect((await call("POST", "/auth/verify", { phone: "0558800487", code })).body.error).toBe("no_code");
  });

  it("can't be re-sent within 30 seconds", async () => {
    await call("POST", "/auth/register", { phone: "0558800487" });
    expect((await call("POST", "/auth/register", { phone: "0558800487" })).body.error).toBe("wait_before_resending");
    clock = new Date(clock.getTime() + 31_000);
    expect((await call("POST", "/auth/register", { phone: "0558800487" })).status).toBe(202);
  });

  it("refuses a bad number, and extra fields such as a PIN", async () => {
    expect((await call("POST", "/auth/register", { phone: "12345" })).body.error).toBe("invalid_phone");
    expect((await call("POST", "/auth/register", { phone: "0558800487", pin: "1234" })).status).toBe(400);
  });
});

describe("sessions (devices)", () => {
  it("lists devices, signs one out, and signs out this device", async () => {
    const phone = await signIn("0558800487", "Phone");
    clock = new Date(clock.getTime() + 60_000);
    const laptop = await signIn("0558800487", "Laptop");
    const list = await call("GET", "/auth/sessions", undefined, laptop.token);
    expect(list.body.sessions.map((s: any) => [s.device, s.current])).toEqual([
      ["Laptop", true],
      ["Phone", false],
    ]);
    expect((await call("DELETE", `/auth/sessions/${phone.session_id}`, undefined, laptop.token)).status).toBe(200);
    expect((await call("GET", "/accounts", undefined, phone.token)).status).toBe(401);
    await call("POST", "/auth/sign-out", undefined, laptop.token);
    expect((await call("GET", "/accounts", undefined, laptop.token)).status).toBe(401);
  });

  it("expire after 30 days, and can't sign out someone else's device", async () => {
    const mine = await signIn("0558800487");
    const theirs = await signIn("0241112233");
    expect((await call("DELETE", `/auth/sessions/${theirs.session_id}`, undefined, mine.token)).status).toBe(404);
    clock = new Date(clock.getTime() + 31 * 24 * 60 * 60_000);
    expect((await call("GET", "/accounts", undefined, mine.token)).status).toBe(401);
  });
});
