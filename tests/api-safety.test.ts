/** FRAUD-001 part 2: pauses, takeover signs, reports from the Safety screen, and the review queue. */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, ReviewRepository, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock: Date;
let db: Database;
let handler: Handler;
const CODE = "123456";
const DEMO_PHONE = "024 412 3456";

const call = async (method: string, path: string, body?: unknown, token?: string, key?: string) =>
  (await handler({
    method,
    path,
    query: {},
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { "idempotency-key": key } : {}) },
    body,
  } as ApiRequest)) as { status: number; body: any };

const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, sessionAuthenticator(db, () => clock), { now: () => clock, newCode: () => CODE }).handler;
});

async function signIn(device: string, wrongFirst = 0) {
  expect((await call("POST", "/auth/register", { phone: DEMO_PHONE })).status).toBe(202);
  for (let i = 0; i < wrongFirst; i++) expect((await call("POST", "/auth/verify", { phone: DEMO_PHONE, code: "000000" })).status).toBe(401);
  const r = await call("POST", "/auth/verify", { phone: DEMO_PHONE, code: CODE, device });
  expect(r.status).toBe(200);
  later(1); // the next code can be asked for after 30 seconds
  return r.body.token as string;
}

let n = 0;
const prepare = (token: string, amount = 20) =>
  call("POST", "/transactions/prepare", { source_account_id: "mtn-momo-main", recipient_phone: "0558800487", amount_minor: cedis(amount) }, token, `key-safety-${++n}`);

/** Prepare, confirm and start approval; then decline on the provider's prompt. */
async function declined(token: string) {
  const p = await prepare(token);
  const ack = p.body.risk?.level === "high" ? { risk_acknowledged: true } : {};
  expect((await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor, ...ack }, token)).status).toBe(200);
  expect((await call("POST", `/transactions/${p.body.id}/authorise`, undefined, token)).status).toBe(200);
  await call("POST", `/dev/transactions/${p.body.id}/decline`, undefined, token);
  const s = await call("POST", `/transactions/${p.body.id}/submit`, undefined, token);
  expect(s.body.status).toBe("failed");
}

describe("pausing sending (temporary restriction)", () => {
  it("the user's own pause stops new payments until they turn sending back on", async () => {
    const token = await signIn("Akua's phone");
    expect((await call("GET", "/safety", undefined, token)).body).toEqual({ pause: null, reports: [] });
    const paused = await call("POST", "/safety/pause", { duration: "24h" }, token);
    expect(paused.status).toBe(201);
    expect(paused.body.pause).toMatchObject({ kind: "self", reason: "user_request", ends_at: "2026-12-17T10:01:00.000Z" });
    expect((await call("POST", "/safety/pause", { duration: "1h" }, token)).body.error).toBe("already_paused");

    const refused = await prepare(token);
    expect(refused).toMatchObject({ status: 423, body: { error: "sending_paused", pause: { kind: "self" } } });
    const bill = await call("POST", "/bills/prepare", { source_account_id: "mtn-momo-main", biller_id: "ecg-prepaid", reference: "01234567890", amount_minor: cedis(50) }, token, "key-bill-pz1");
    expect(bill.status).toBe(423);
    // Reading still works.
    expect((await call("GET", "/balances", undefined, token)).status).toBe(200);

    expect((await call("POST", "/safety/resume", undefined, token)).body).toEqual({ pause: null });
    expect((await prepare(token)).status).toBe(201);
  });

  it("a payment prepared before the pause can't be confirmed during it", async () => {
    const token = await signIn("Akua's phone");
    const p = await prepare(token);
    await call("POST", "/safety/pause", { duration: "until_resumed" }, token);
    const c = await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor }, token);
    expect(c).toMatchObject({ status: 423, body: { pause: { ends_at: null } } });
  });

  it("a timed pause ends on its own", async () => {
    const token = await signIn("Akua's phone");
    await call("POST", "/safety/pause", { duration: "1h" }, token);
    later(61);
    expect((await call("GET", "/safety", undefined, token)).body.pause).toBeNull();
  });
});

describe("account-takeover signs", () => {
  it("three declined approvals in half an hour pause sending for 30 minutes, notify, and flag a review; the user can't lift it", async () => {
    const token = await signIn("Akua's phone");
    await declined(token);
    // Two declines: the next payment carries a warning.
    await declined(token);
    const third = await prepare(token);
    expect(third.body.risk.signals).toContainEqual({ code: "recent_declines", count: 2, minutes: 30 });
    expect(third.body.risk.level).toBe("high");
    await call("POST", `/transactions/${third.body.id}/cancel`, undefined, token);
    await declined(token);

    const status = (await call("GET", "/safety", undefined, token)).body;
    expect(status.pause).toMatchObject({ kind: "automatic", reason: "repeated_declines" });
    expect((await prepare(token)).status).toBe(423);
    expect((await call("POST", "/safety/resume", undefined, token)).body.error).toBe("automatic_pause");
    const notices = (await call("GET", "/notifications", undefined, token)).body.items;
    expect(notices.map((x: any) => x.kind)).toContain("security_paused");
    const flags = new ReviewRepository(db).open();
    expect(flags.filter((f) => f.kind === "automatic_pause")).toHaveLength(1);
    expect(flags.filter((f) => f.kind === "high_risk_payment").length).toBeGreaterThan(0);

    // A reviewer can lift it early; otherwise it ends after 30 minutes.
    const flag = flags.find((f) => f.kind === "automatic_pause")!;
    expect(new ReviewRepository(db).review(flag.id, "pause_lifted", clock)).toBe(true);
    expect((await call("GET", "/safety", undefined, token)).body.pause).toBeNull();
    expect(new ReviewRepository(db).review(flag.id, "no_action", clock)).toBe(false); // reviewed once
  });

  it("a phone that signed in after another one gets a note; after wrong codes, a high warning; the other phone is told", async () => {
    const first = await signIn("Akua's phone");
    expect((await prepare(first)).body.risk.signals).not.toContainEqual(expect.objectContaining({ code: "new_device" }));

    later(60);
    const second = await signIn("Unknown phone");
    expect((await prepare(second)).body.risk.signals).toContainEqual({ code: "new_device", hours: 0 });
    const notices = (await call("GET", "/notifications", undefined, first)).body.items;
    expect(notices.find((x: any) => x.kind === "security_sign_in")?.data).toEqual({ device: "Unknown phone" });

    later(60);
    const third = await signIn("Another phone", 3);
    const risky = await prepare(third);
    expect(risky.body.risk).toMatchObject({ level: "high" });
    expect(risky.body.risk.signals).toContainEqual({ code: "failed_sign_ins", count: 3 });

    // A day later the phone is no longer "new".
    later(24 * 60);
    expect((await prepare(second)).body.risk.signals.map((s: any) => s.code)).not.toContain("new_device");
  });
});

describe("reports from the Safety screen", () => {
  it("a report needs no payment; one about an unsent payment stops it; every report waits for review", async () => {
    const token = await signIn("Akua's phone");
    const r = await call("POST", "/safety/reports", { reason: "account_misuse" }, token);
    expect(r).toMatchObject({ status: 201, body: { stopped: false, report: { reason: "account_misuse", channel: "safety_screen", status: "open", transaction_id: null } } });

    const p = await prepare(token);
    const r2 = await call("POST", "/safety/reports", { reason: "pressured", transaction_id: p.body.id }, token);
    expect(r2.body.stopped).toBe(true);
    expect((await call("GET", `/transactions/${p.body.id}`, undefined, token)).body.status).toBe("cancelled");
    expect((await call("GET", "/safety", undefined, token)).body.reports.map((x: any) => x.reason)).toEqual(["pressured", "account_misuse"]);

    const queue = new ReviewRepository(db).open().filter((f) => f.kind === "fraud_report");
    expect(queue.map((f) => f.userId)).toEqual([DEMO_USER, DEMO_USER]);
    new ReviewRepository(db).review(queue[0]!.id, "contacted_user", clock);
    expect((await call("GET", "/safety", undefined, token)).body.reports.find((x: any) => x.reason === "account_misuse").status).toBe("reviewed");
    // Not someone else's payment.
    expect((await call("POST", "/safety/reports", { reason: "other", transaction_id: "tx_nope" }, token)).status).toBe(404);
    expect((await call("POST", "/safety/reports", { reason: "made_up" }, token)).status).toBe(400);
  });

  it("records can't be deleted or rewritten", () => {
    expect(() => db.prepare("DELETE FROM sending_pauses").run()).not.toThrow(); // nothing to delete yet
    db.prepare("INSERT INTO sending_pauses (id, user_id, kind, reason, started_at) VALUES ('p1', ?, 'self', 'user_request', '2026-12-16T10:00:00Z')").run(DEMO_USER);
    expect(() => db.prepare("DELETE FROM sending_pauses").run()).toThrow(/cannot be deleted/);
    expect(() => db.prepare("UPDATE sending_pauses SET kind = 'automatic'").run()).toThrow(/only be lifted/);
    db.prepare("UPDATE sending_pauses SET lifted_at = '2026-12-16T11:00:00Z', lifted_by = 'user'").run();
    expect(() => db.prepare("UPDATE sending_pauses SET lifted_at = '2026-12-16T12:00:00Z'").run()).toThrow(/only be lifted/);
    expect(() => db.prepare("DELETE FROM security_events").run()).not.toThrow();
  });
});
