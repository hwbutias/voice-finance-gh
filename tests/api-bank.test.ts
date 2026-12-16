import { beforeEach, describe, expect, it } from "vitest";
import { bankNamed, bankRecipientId, checkAccountNumber, maskAccount, parseBankRecipient } from "../src/banks.js";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };

const prepare = (body: Record<string, unknown>, user: string | null = DEMO_USER) =>
  call("POST", "/transactions/prepare", { source_account_id: "mtn-momo-main", ...body }, { "idempotency-key": `bank-key-${String(++keys).padStart(4, "0")}` }, user);

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("bank helpers", () => {
  it("names banks, checks numbers and masks them", () => {
    expect(bankNamed("GCB")?.code).toBe("gcb");
    expect(bankNamed("ecobank")?.code).toBe("eco");
    expect(bankNamed("Stanbic Bank")?.code).toBe("stb");
    expect(bankNamed("Nowhere")).toBeNull();
    expect(checkAccountNumber("1021 3000 40506")).toEqual({ ok: true, accountNumber: "1021300040506" });
    expect(checkAccountNumber("12345").ok).toBe(false);
    expect(parseBankRecipient(bankRecipientId({ bankCode: "gcb", accountNumber: "1021300040506" }))).toEqual({ bankCode: "gcb", accountNumber: "1021300040506" });
    expect(parseBankRecipient("+233244123456")).toBeNull();
    expect(maskAccount("1021300040506")).toBe("••• 0506");
  });
});

describe("bank accounts as recipients (REC-07)", () => {
  it("checks the account holder's name before anything is chosen", async () => {
    const r = await call("POST", "/recipients/verify-bank", { source_account_id: "mtn-momo-main", bank_code: "gcb", account_number: "1021300040506" });
    expect(r.body).toEqual({ name: "Kwame Boateng", bank_code: "gcb", bank_name: "GCB Bank", account_masked: "••• 0506" });
    const missing = await call("POST", "/recipients/verify-bank", { source_account_id: "mtn-momo-main", bank_code: "gcb", account_number: "1111111111" });
    expect([missing.status, missing.body.error]).toEqual([422, "recipient_not_found"]);
    expect((await call("POST", "/recipients/verify-bank", { source_account_id: "mtn-momo-main", bank_code: "xyz", account_number: "1021300040506" })).body.error).toBe("unknown_bank");
    expect((await call("POST", "/recipients/verify-bank", { source_account_id: "mtn-momo-main", bank_code: "gcb", account_number: "12" })).body.error).toBe("invalid_account_number");
    expect((await call("POST", "/recipients/verify-bank", { source_account_id: "mtn-momo-main", bank_code: "gcb", account_number: "1021300040506" }, {}, null)).status).toBe(401);
  });

  it("goes through the same confirm and provider-approval steps, never showing the full number", async () => {
    const prepared = await prepare({ recipient_bank: { bank_code: "gcb", account_number: "1021300040506" }, amount_minor: 20000 });
    expect(prepared.status).toBe(201);
    expect(prepared.body).toMatchObject({
      status: "awaiting_confirmation",
      recipient: { name: "Kwame Boateng", network: "GCB Bank", phone_masked: null },
      bank: { bank_code: "gcb", bank_name: "GCB Bank", account_masked: "••• 0506" },
    });
    const id = prepared.body.id;
    await call("POST", `/transactions/${id}/confirm`, { amount_minor: 20000, fee_minor: prepared.body.fee_minor });
    await call("POST", `/transactions/${id}/authorise`);
    // Not approved yet: submitting is refused.
    expect((await call("POST", `/transactions/${id}/submit`)).status).not.toBe(200);
    await call("POST", `/dev/transactions/${id}/approve`);
    await call("POST", `/dev/transactions/${id}/next-outcome`, { outcome: "successful" });
    const done = await call("POST", `/transactions/${id}/submit`);
    expect(done.body.status).toBe("successful");
    const listed = await call("GET", "/transactions");
    expect(JSON.stringify(listed.body)).not.toContain("1021300040506");
    expect(JSON.stringify(done.body)).not.toContain("1021300040506");
  });

  it("refuses unknown accounts, a phone and bank together, and a switch to a phone number", async () => {
    const unknown = await prepare({ recipient_bank: { bank_code: "eco", account_number: "9999999999" }, amount_minor: 1000 });
    expect([unknown.status, unknown.body.error]).toEqual([422, "recipient_not_found"]);
    expect((await prepare({ recipient_bank: { bank_code: "eco", account_number: "1441000123456" }, recipient_phone: "0244123456", amount_minor: 1000 })).status).toBe(400);
    expect((await prepare({ amount_minor: 1000 })).status).toBe(400);

    const ok = await prepare({ recipient_bank: { bank_code: "eco", account_number: "1441000123456" }, amount_minor: 1000 });
    expect(ok.body.recipient.name).toBe("Efua Sarpong");
    expect((await call("POST", `/transactions/${ok.body.id}/change`, { recipient_phone: "0244123456" })).body.error).toBe("bank_recipient_fixed");
    const changed = await call("POST", `/transactions/${ok.body.id}/change`, { amount_minor: 1500 });
    expect(changed.body).toMatchObject({ status: "awaiting_confirmation", amount_minor: 1500, bank: { account_masked: "••• 3456" } });
  });

  it("another user can't see the payment", async () => {
    const mine = await prepare({ recipient_bank: { bank_code: "cal", account_number: "1400002345678" }, amount_minor: 1000 });
    expect((await call("GET", `/transactions/${mine.body.id}`, undefined, {}, "other")).status).toBe(404);
  });
});
