import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-15T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };

const prepare = (body: Record<string, unknown>) =>
  call("POST", "/bills/prepare", { source_account_id: "mtn-momo-main", ...body }, { "idempotency-key": `bill-key-${String(++keys).padStart(4, "0")}` });

/** Confirm, approve on the simulated provider prompt, submit. */
async function finish(prepared: { id: string; amount_minor: number; fee_minor: number }) {
  await call("POST", `/transactions/${prepared.id}/confirm`, { amount_minor: prepared.amount_minor, fee_minor: prepared.fee_minor });
  await call("POST", `/transactions/${prepared.id}/authorise`);
  await call("POST", `/dev/transactions/${prepared.id}/approve`);
  await call("POST", `/dev/transactions/${prepared.id}/next-outcome`, { outcome: "successful" });
  return call("POST", `/transactions/${prepared.id}/submit`);
}

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("catalogue and lookup (BILL-01..03)", () => {
  it("lists demo billers by category, with bundles for data", async () => {
    const r = await call("GET", "/bills/billers");
    expect(r.status).toBe(200);
    expect(r.body.billers.map((b: any) => b.category)).toEqual(expect.arrayContaining(["electricity", "water", "tv", "internet", "airtime", "data"]));
    expect(r.body.billers.every((b: any) => b.demo === true)).toBe(true);
    expect(r.body.billers.find((b: any) => b.id === "mtn-data").bundles[0]).toEqual({ id: "mtn-1gb", label: "1 GB · 30 days", price_minor: 1000 });
    expect(r.body.saved).toEqual([]);
  });

  it("shows the name on the bill and what is due, never the full number", async () => {
    const r = await call("POST", "/bills/lookup", { biller_id: "ghana-water", reference: "2001 2345 67" });
    expect(r.body).toEqual({ biller_id: "ghana-water", reference_masked: "••• 4567", customer_name: "Akua Asantewaa", outstanding_minor: 6720, demo: true });
    expect((await call("POST", "/bills/lookup", { biller_id: "ghana-water", reference: "12" })).body.error).toBe("invalid_reference");
    expect((await call("POST", "/bills/lookup", { biller_id: "dstv", reference: "1111111111" })).status).toBe(422);
    expect((await call("POST", "/bills/lookup", { biller_id: "dstv", reference: "1111111111" }, {}, null)).status).toBe(401);
  });
});

describe("paying (BILL-04, BILL-05, BILL-07)", () => {
  it("prepaid electricity: confirm the meter's name and fee, approve on the provider prompt, get a DEMO token", async () => {
    const prepared = await prepare({ biller_id: "ecg-prepaid", reference: "0123 4567 890", amount_minor: 5000 });
    expect(prepared.status).toBe(201);
    expect(prepared.body).toMatchObject({
      status: "awaiting_confirmation",
      amount_minor: 5000,
      recipient: { name: "Akua Asantewaa", network: "ECG Prepaid", phone_masked: null },
      bill: { biller_id: "ecg-prepaid", kind: "prepaid", reference_masked: "••• 7890", token: null, demo: true },
    });
    expect(prepared.body.fee_minor).toBeGreaterThanOrEqual(0);
    const done = await finish(prepared.body);
    expect(done.body.status).toBe("successful");
    expect(done.body.bill.token).toEqual({ value: expect.stringMatching(/^\d{4}( \d{4}){4}$/), demo: true });
    expect(JSON.stringify(done.body)).not.toContain("01234567890");
    // It shows in the history like any payment.
    expect((await call("GET", `/transactions/${prepared.body.id}`)).body.bill.token.value).toBe(done.body.bill.token.value);
  });

  it("data bundles cost the bundle's price and can't be changed; airtime checks the network", async () => {
    const data = await prepare({ biller_id: "mtn-data", reference: "024 412 3456", bundle_id: "mtn-5gb" });
    expect(data.body).toMatchObject({ amount_minor: 4000, bill: { bundle: { id: "mtn-5gb", label: "5 GB · 30 days" }, reference_masked: "024 ••• 3456", token: null } });
    expect((await call("POST", `/transactions/${data.body.id}/change`, { amount_minor: 1000 })).body.error).toBe("bundle_amount_fixed");
    expect((await call("POST", `/transactions/${data.body.id}/change`, { recipient_phone: "0201234567" })).body.error).toBe("bill_recipient_fixed");

    expect((await prepare({ biller_id: "telecel-airtime", reference: "0244123456", amount_minor: 500 })).body.error).toBe("wrong_network");
    expect((await prepare({ biller_id: "mtn-airtime", reference: "0244123456", amount_minor: 50_000_00 })).body.error).toBe("amount_out_of_range");
    expect((await prepare({ biller_id: "mtn-data", reference: "0244123456", amount_minor: 500 })).body.error).toBe("unknown_bundle");
  });

  it("postpaid amounts can be changed within limits, and need a new confirmation", async () => {
    const prepared = await prepare({ biller_id: "dstv", reference: "7012345678", amount_minor: 16500 });
    const changed = await call("POST", `/transactions/${prepared.body.id}/change`, { amount_minor: 10000 });
    expect(changed.body).toMatchObject({ status: "awaiting_confirmation", amount_minor: 10000, bill: { biller_id: "dstv" } });
    expect((await call("POST", `/transactions/${prepared.body.id}/change`, { amount_minor: 1 })).body.error).toBe("amount_out_of_range");
  });

  it("a retried prepare with the same key never makes a second payment", async () => {
    const headers = { "idempotency-key": "bill-retry-0001" };
    const body = { source_account_id: "mtn-momo-main", biller_id: "surfline", reference: "55123456", amount_minor: 29900 };
    const first = await call("POST", "/bills/prepare", body, headers);
    const again = await call("POST", "/bills/prepare", body, headers);
    expect(again.body).toMatchObject({ id: first.body.id, replayed: true });
  });

  it("refuses low balances, unknown billers and someone else's account", async () => {
    expect((await prepare({ source_account_id: "at-money-main", biller_id: "ecg-postpaid", reference: "0102030405", amount_minor: 500000 })).body.error).toBe("insufficient_funds");
    expect((await prepare({ biller_id: "nope", reference: "1", amount_minor: 100 })).status).toBe(404);
    expect((await prepare({ source_account_id: "nope", biller_id: "dstv", reference: "7012345678", amount_minor: 100 })).body.error).toBe("account_not_found");
    expect((await call("POST", "/bills/prepare", { source_account_id: "mtn-momo-main", biller_id: "dstv", reference: "7012345678", amount_minor: 100 })).body.error).toBe("idempotency_key_required");
    expect((await prepare({ biller_id: "dstv", reference: "7012345678", amount_minor: 100, pin: "1234" })).status).toBe(400);
  });
});

describe("saved billers (BILL-06)", () => {
  it("saves after checking with the biller, pays from the saved one, and removes it", async () => {
    const saved = await call("POST", "/bills/saved", { biller_id: "ecg-prepaid", reference: "01234567890", nickname: "Home light" });
    expect(saved.status).toBe(201);
    expect(saved.body.saved).toMatchObject({ biller_name: "ECG Prepaid", nickname: "Home light", reference_masked: "••• 7890", customer_name: "Akua Asantewaa" });
    expect(JSON.stringify(saved.body)).not.toContain("01234567890");
    expect((await call("POST", "/bills/saved", { biller_id: "ecg-prepaid", reference: "0123 4567 890" })).body.already_saved).toBe(true);
    expect((await call("POST", "/bills/saved", { biller_id: "dstv", reference: "1111111111" })).status).toBe(422);
    expect((await call("GET", "/bills/billers")).body.saved).toHaveLength(1);

    const paid = await prepare({ saved_biller_id: saved.body.saved.id, amount_minor: 2000 });
    expect(paid.body).toMatchObject({ status: "awaiting_confirmation", bill: { biller_id: "ecg-prepaid" } });

    // Another user can't see or use it.
    expect((await call("GET", "/bills/saved", undefined, {}, "other")).body.saved).toEqual([]);
    expect((await call("DELETE", `/bills/saved/${saved.body.saved.id}`, undefined, {}, "other")).status).toBe(404);

    expect((await call("DELETE", `/bills/saved/${saved.body.saved.id}`)).status).toBe(200);
    expect((await call("GET", "/bills/saved")).body.saved).toEqual([]);
    expect((await prepare({ saved_biller_id: saved.body.saved.id, amount_minor: 2000 })).body.error).toBe("saved_biller_not_found");
  });
});

describe("POST /bills/routes (ROUTE-001)", () => {
  it("compares every account for a bill, cheapest first, without preparing anything", async () => {
    const r = await call("POST", "/bills/routes", { biller_id: "ecg-prepaid", reference: "0123 4567 890", amount_minor: 30000 });
    expect(r.status).toBe(200);
    expect(r.body.routes.map((x: any) => [x.account_id, x.fee_minor, x.arrival, x.status, x.recommended])).toEqual([
      ["gcb-savings", 150, "within_minutes", "ok", true],
      ["mtn-momo-main", 300, "instant", "ok", false],
      ["telecel-cash-main", 300, "instant", "ok", false],
      ["at-money-main", null, null, "insufficient", false],
    ]);
    expect((await call("GET", "/transactions")).body.transactions ?? []).toEqual([]);
  });
  it("checks the bill like preparing does", async () => {
    expect((await call("POST", "/bills/routes", { biller_id: "ecg-prepaid", reference: "12", amount_minor: 5000 })).status).toBe(400);
    expect((await call("POST", "/bills/routes", { biller_id: "ecg-prepaid", reference: "0123 4567 890" })).status).toBe(400);
    expect((await call("POST", "/bills/routes", { saved_biller_id: "nope", amount_minor: 5000 })).status).toBe(404);
    expect((await call("POST", "/bills/routes", { biller_id: "ecg-prepaid", reference: "0123 4567 890", amount_minor: 5000 }, {}, null)).status).toBe(401);
  });
});
