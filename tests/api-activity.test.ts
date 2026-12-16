/** Activity: history, details, and status recovery after the app was closed (PRD §36.1). */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-15T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) =>
  (await handler({ method, path, query: {}, headers: { authorization: DEMO_USER, ...extra }, body } as ApiRequest)) as { status: number; body: any };

/** Send GH₵10 to Ama from Telecel; the provider answers `outcome` on submit. */
async function pay(outcome: "successful" | "pending" | "unknown") {
  const prepared = await call(
    "POST",
    "/transactions/prepare",
    { source_account_id: "telecel-cash-main", recipient_phone: "0558800487", amount_minor: 1000 },
    { "idempotency-key": `key-${String(++keys).padStart(6, "0")}` },
  );
  const id = prepared.body.id as string;
  await call("POST", `/transactions/${id}/confirm`, { amount_minor: 1000, fee_minor: prepared.body.fee_minor });
  await call("POST", `/transactions/${id}/authorise`);
  await call("POST", `/dev/transactions/${id}/approve`);
  await call("POST", `/dev/transactions/${id}/next-outcome`, { outcome });
  const submitted = await call("POST", `/transactions/${id}/submit`);
  return { id, status: submitted.body.status as string };
}

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("history", () => {
  it("lists payments newest first with times, names and masked numbers only", async () => {
    await pay("successful");
    const list = await call("GET", "/transactions");
    expect(list.body.transactions).toHaveLength(1);
    const tx = list.body.transactions[0];
    expect(tx).toMatchObject({ status: "successful", amount_minor: 1000, created_at: clock.toISOString(), recipient: { name: "Ama Mensah", phone_masked: "055 ••• 0487" } });
    expect(tx.history.length).toBeGreaterThan(3);
    expect(JSON.stringify(list.body)).not.toContain("0558800487");
  });
});

describe("status recovery (PRD §36.1)", () => {
  it("asks the provider about unfinished payments and records the answer, without re-sending", async () => {
    const done = await pay("successful");
    const waiting = await pay("pending");
    expect(waiting.status).toBe("pending");
    // While the app was closed, the network settled it.
    const tx = (await call("GET", `/transactions/${waiting.id}`)).body;
    await call("POST", `/dev/transactions/${waiting.id}/settle/successful`);
    expect(tx.status).toBe("pending");

    const r = await call("POST", "/transactions/check-in-flight");
    expect(r.body).toEqual({ checked: 1, results: [{ id: waiting.id, before: "pending", after: "successful", reachable: true }] });
    expect((await call("GET", `/transactions/${waiting.id}`)).body.status).toBe("successful");
    expect((await call("GET", `/transactions/${done.id}`)).body.status).toBe("successful");
    // Nothing left to check.
    expect((await call("POST", "/transactions/check-in-flight")).body.checked).toBe(0);
  });

  it("an unknown result stays unknown until the provider knows (never retried blindly)", async () => {
    const unsure = await pay("unknown");
    const r = await call("POST", "/transactions/check-in-flight");
    expect(r.body.results[0]).toMatchObject({ id: unsure.id, before: "unknown" });
    expect((await call("GET", "/transactions")).body.transactions).toHaveLength(1); // no second payment
  });

  it("takes no body", async () => {
    expect((await call("POST", "/transactions/check-in-flight", { pin: "1234" })).status).toBe(400);
  });
});
