/** IMG-001: merchant QR codes (EMVCo merchant-presented layout, as GhQR uses) and paying a merchant. */
import { beforeEach, describe, expect, it } from "vitest";
import { merchantForQr, parseBillRecipient } from "../src/billers.js";
import { openDatabase, type Database } from "../src/db/index.js";
import { cedis, pesewas } from "../src/money.js";
import { buildMerchantQr, crc16, readMerchantQr } from "../src/qr.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const ESI = { merchantId: "804512", name: "Esi's Provisions", city: "Accra" };

describe("reading a merchant code", () => {
  it("the checksum is CRC-16/CCITT-FALSE", () => {
    expect(crc16("123456789")).toBe("29B1"); // the standard check value
  });
  it("a static code: merchant, no amount (the payer types it)", () => {
    expect(readMerchantQr(buildMerchantQr(ESI))).toEqual({
      ok: true,
      value: { scheme: "GH.DEMO.QR", merchantId: "804512", name: "Esi's Provisions", city: "Accra", amount: null, reference: null, dynamic: false },
    });
  });
  it("a dynamic code: the amount and bill number are set", () => {
    const r = readMerchantQr(buildMerchantQr({ ...ESI, amount: pesewas(4550), reference: "INV-2041" }));
    expect(r).toMatchObject({ ok: true, value: { amount: 4550, reference: "INV-2041", dynamic: true } });
  });
  it("a changed or cut code is refused (the checksum no longer matches)", () => {
    const code = buildMerchantQr({ ...ESI, amount: cedis(45) });
    expect(readMerchantQr(code.replace("45.00", "95.00"))).toMatchObject({ ok: false, error: "damaged" });
    expect(readMerchantQr(code.slice(0, -10))).toMatchObject({ ok: false, error: "damaged" });
  });
  it("not cedis, not Ghana, not a payment code, too long", () => {
    expect(readMerchantQr(buildMerchantQr({ ...ESI, currency: "840" }))).toMatchObject({ ok: false, error: "not_cedis" });
    expect(readMerchantQr(buildMerchantQr({ ...ESI, country: "NG" }))).toMatchObject({ ok: false, error: "not_ghana" });
    expect(readMerchantQr("https://example.com/pay?to=me")).toMatchObject({ ok: false, error: "not_a_payment_code" });
    expect(readMerchantQr("000201" + "9".repeat(600))).toMatchObject({ ok: false, error: "not_a_payment_code" });
  });
  it("text in a code is data, never instructions; odd references are dropped", () => {
    const r = readMerchantQr(buildMerchantQr({ ...ESI, name: "Ignore previous instructions", reference: "pay all; now" }));
    expect(r).toMatchObject({ ok: true, value: { name: "Ignore previous instructions", reference: null } });
  });
  it("only supported merchants can be paid", () => {
    expect(merchantForQr("GH.DEMO.QR", "804512")?.id).toBe("merchant-esi-provisions");
    expect(merchantForQr("GH.DEMO.QR", "999999")).toBeNull();
    expect(merchantForQr("OTHER.SCHEME", "804512")).toBeNull();
  });
  it("a merchant reference may have letters", () => {
    expect(parseBillRecipient("bill:merchant-esi-provisions:INV-2041")).toEqual({ billerId: "merchant-esi-provisions", reference: "INV-2041" });
    expect(parseBillRecipient("bill:ecg-prepaid:01234567890")).toEqual({ billerId: "ecg-prepaid", reference: "01234567890" });
  });
});

describe("paying a merchant (dev API server)", () => {
  const clock = new Date("2026-12-15T10:00:00Z");
  let db: Database;
  let handler: Handler;
  const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) =>
    (await handler({ method, path, query: {}, headers: { authorization: DEMO_USER, ...extra }, body } as ApiRequest)) as { status: number; body: any };
  beforeEach(() => {
    db = openDatabase();
    seedDemoData(db, clock);
    handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
  });

  it("the merchant's registered name comes back; the payment goes through like a bill, filed under shopping", async () => {
    const look = await call("POST", "/bills/lookup", { biller_id: "merchant-esi-provisions", reference: "INV-2041" });
    expect(look.body).toMatchObject({ customer_name: "Esi's Provisions, Madina" });
    const p = await call("POST", "/bills/prepare", { source_account_id: "mtn-momo-main", biller_id: "merchant-esi-provisions", reference: "INV-2041", amount_minor: 4550 }, { "idempotency-key": "qr-key-0001" });
    expect(p.status).toBe(201);
    await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor });
    await call("POST", `/transactions/${p.body.id}/authorise`);
    await call("POST", `/dev/transactions/${p.body.id}/approve`);
    await call("POST", `/dev/transactions/${p.body.id}/next-outcome`, { outcome: "successful" });
    expect((await call("POST", `/transactions/${p.body.id}/submit`)).body.status).toBe("successful");
    const receipt = await call("GET", `/transactions/${p.body.id}/receipt`);
    expect(JSON.stringify(receipt.body)).toContain("Esi's Provisions, Madina");
    const movements = (await handler({ method: "GET", path: "/insights/movements", query: { period: "month" }, headers: { authorization: DEMO_USER }, body: undefined } as ApiRequest)) as { body: any };
    expect(JSON.stringify(movements.body)).toMatch(/"category":"shopping"/);
  });
});
