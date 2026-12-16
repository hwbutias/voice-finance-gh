import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { receiptNumber } from "../src/receipts.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock = new Date("2026-12-16T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };
const key = () => ({ "idempotency-key": `receipt-key-${String(++keys).padStart(4, "0")}` });

/** Prepare, confirm, approve on the provider prompt, submit with the given outcome. */
async function pay(prepared: { status: number; body: any }, outcome: "successful" | "pending" | "failed" = "successful") {
  const p = prepared.body;
  await call("POST", `/transactions/${p.id}/confirm`, { amount_minor: p.amount_minor, fee_minor: p.fee_minor });
  await call("POST", `/transactions/${p.id}/authorise`);
  await call("POST", `/dev/transactions/${p.id}/approve`);
  await call("POST", `/dev/transactions/${p.id}/next-outcome`, { outcome });
  return call("POST", `/transactions/${p.id}/submit`);
}
const transfer = (body: Record<string, unknown>) => call("POST", "/transactions/prepare", { source_account_id: "mtn-momo-main", amount_minor: 2000, ...body }, key());

beforeEach(() => {
  clock = new Date("2026-12-16T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("receipts (TXN-07, §41)", () => {
  it("numbers receipts by day and sequence", () => {
    expect(receiptNumber(42, "2026-12-16T10:00:00.000Z")).toBe("RC-20261216-000042");
  });

  it("a successful transfer gets one receipt, with masked numbers only, marked DEMO", async () => {
    const prepared = await transfer({ recipient_phone: "0558800487" });
    expect(prepared.body.receipt).toBeNull();
    expect((await call("GET", `/transactions/${prepared.body.id}/receipt`)).body.error).toBe("no_receipt");

    const done = await pay(prepared);
    expect(done.body.receipt).toEqual({ number: "RC-20261216-000001", issued_at: "2026-12-16T10:00:00.000Z" });
    const r = await call("GET", `/transactions/${prepared.body.id}/receipt`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      number: "RC-20261216-000001",
      kind: "transfer",
      amount_minor: 2000,
      total_minor: 2000 + prepared.body.fee_minor,
      from: { name: "MTN MoMo", masked: expect.stringContaining("•••") },
      to: { name: "Ama Mensah", masked: "055 ••• 0487", via: "MTN" },
      bill: null,
      provider_reference: done.body.provider_reference,
      demo: true,
    });
    expect(JSON.stringify(r.body)).not.toContain("0558800487");

    // Issued once: later reads return the very same receipt, even on another day.
    clock = new Date("2026-12-20T09:00:00Z");
    expect((await call("GET", `/transactions/${prepared.body.id}/receipt`)).body).toEqual(r.body);
    expect((await call("GET", `/transactions/${prepared.body.id}`)).body.receipt.number).toBe("RC-20261216-000001");
  });

  it("bank transfers and bills say where the money went; numbers keep counting", async () => {
    const bank = await pay(await transfer({ recipient_bank: { bank_code: "gcb", account_number: "1021300040506" } }));
    const bankReceipt = (await call("GET", `/transactions/${bank.body.id}/receipt`)).body;
    expect(bankReceipt).toMatchObject({ number: "RC-20261216-000001", kind: "bank_transfer", to: { name: "Kwame Boateng", masked: "••• 0506", via: "GCB Bank" } });

    const bill = await call("POST", "/bills/prepare", { source_account_id: "mtn-momo-main", biller_id: "ecg-prepaid", reference: "01234567890", amount_minor: 5000 }, key());
    const paid = await pay(bill);
    const billReceipt = (await call("GET", `/transactions/${paid.body.id}/receipt`)).body;
    expect(billReceipt).toMatchObject({
      number: "RC-20261216-000002",
      kind: "bill",
      to: { name: "Akua Asantewaa", masked: "••• 7890", via: "ECG Prepaid" },
      bill: { biller_name: "ECG Prepaid", token: paid.body.bill.token.value },
    });
  });

  it("no receipt until the provider confirms; a pending payment gets one once it settles", async () => {
    const prepared = await transfer({ recipient_phone: "0558800487" });
    const pending = await pay(prepared, "pending");
    expect(pending.body.receipt).toBeNull();
    expect((await call("GET", `/transactions/${prepared.body.id}/receipt`)).status).toBe(409);
    await call("POST", `/dev/transactions/${prepared.body.id}/settle/successful`);
    const checked = await call("GET", `/transactions/${prepared.body.id}/status`);
    expect(checked.body.status).toBe("successful");
    expect(checked.body.receipt.number).toMatch(/^RC-20261216-\d{6}$/);

    const failed = await pay(await transfer({ recipient_phone: "0558800487" }), "failed");
    expect((await call("GET", `/transactions/${failed.body.id}/receipt`)).status).toBe(409);
  });

  it("another user can't read it", async () => {
    const done = await pay(await transfer({ recipient_phone: "0558800487" }));
    expect((await call("GET", `/transactions/${done.body.id}/receipt`, undefined, {}, "other")).status).toBe(404);
    expect((await call("GET", `/transactions/${done.body.id}/receipt`, undefined, {}, null)).status).toBe(401);
  });
});
