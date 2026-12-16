/** BIZ-001 part 2 over the API: customers, invoices, payments and receipts. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T15:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };
const key = () => ({ "idempotency-key": `inv-key-${String(++keys).padStart(4, "0")}` });

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => (r.headers.authorization as string | undefined) ?? null, { now: () => clock }).handler;
});

async function newInvoice(extra: Record<string, unknown> = {}, k = key()) {
  const made = await call("POST", "/business/customers", { name: "Yaa Asantewaa Stores", phone: "0244556677" });
  const customer = made.status === 409 ? made.body.customer : made.body;
  return call(
    "POST",
    "/business/invoices",
    {
      customer_id: customer.id,
      category: "goods",
      lines: [
        { description: "Bag of sugar", quantity: 2, unit_price_minor: cedis(120) },
        { description: "Milk (tin)", quantity: 5, unit_price_minor: 1_250 },
      ],
      issued_on: "2026-12-16",
      due_on: "2026-12-23",
      payment_note: "MoMo 024 412 3456",
      ...extra,
    },
    k,
  );
}

describe("demo invoices", () => {
  it("one paid, one overdue, one part paid", async () => {
    const r = await call("GET", "/business/invoices");
    expect(r.body.invoices.map((i: any) => [i.label, i.status, i.overdue, i.outstanding_minor])).toEqual([
      ["INV-0003", "part_paid", false, cedis(420)],
      ["INV-0002", "unpaid", true, cedis(250)],
      ["INV-0001", "paid", false, 0],
    ]);
    const customers = (await call("GET", "/business/customers")).body.customers;
    expect(customers.map((c: any) => c.name)).toContain("Kojo Mensah");
    expect(customers.find((c: any) => c.name.startsWith("Auntie")).phone).toBe("020 123 4567");
  });
});

describe("customers", () => {
  it("checks the name and phone, and won't make the same customer twice", async () => {
    expect((await call("POST", "/business/customers", { name: "Ama", phone: "123" })).body.error).toBe("invalid_phone");
    const made = await call("POST", "/business/customers", { name: "Ama Serwaa", phone: null });
    expect(made.status).toBe(201);
    const again = await call("POST", "/business/customers", { name: " ama  serwaa ", phone: null });
    expect(again.status).toBe(409);
    expect(again.body.customer.id).toBe(made.body.id);
  });
});

describe("invoices", () => {
  it("numbers invoices in order and adds up the items", async () => {
    const r = await newInvoice();
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ label: "INV-0004", total_minor: cedis(240) + 6_250, status: "unpaid", overdue: false, payment_note: "MoMo 024 412 3456" });
  });

  it("a repeated request makes one invoice", async () => {
    const k = key();
    const first = await newInvoice({}, k);
    const again = await newInvoice({}, k);
    expect(again.body).toMatchObject({ id: first.body.id, replayed: true });
    expect((await call("GET", "/business/invoices")).body.invoices).toHaveLength(4);
  });

  it("refuses a customer from another business, and bad items", async () => {
    await call("PUT", "/business/profile", { name: "Kwame Tailoring", trade: null }, {}, "other");
    const demoCustomer = (await call("GET", "/business/customers")).body.customers[0].id;
    const r = await call("POST", "/business/invoices", { customer_id: demoCustomer, category: "services", lines: [{ description: "Kaba", quantity: 1, unit_price_minor: cedis(80) }], issued_on: "2026-12-16", due_on: "2026-12-20", payment_note: null }, key(), "other");
    expect(r.status).toBe(404);
    expect((await newInvoice({ lines: [] })).body.error).toBe("no_lines");
    expect((await newInvoice({ lines: [{ description: "x", quantity: 1, unit_price_minor: 0 }] })).body.error).toBe("invalid_line");
    expect((await newInvoice({ due_on: "2026-12-01" })).body.error).toBe("due_before_issue");
  });
});

describe("payments and receipts", () => {
  it("a payment is a sale with a receipt; the invoice shows what is still owed", async () => {
    const invoice = (await newInvoice()).body;
    const k = key();
    const paid = await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(100), method: "momo", occurred_on: "2026-12-16" }, k);
    expect(paid.status).toBe(201);
    expect(paid.body).toMatchObject({ kind: "sale", amount_minor: cedis(100), invoice_id: invoice.id, receipt_number: 3, note: "INV-0004" });
    expect((await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(100), method: "momo", occurred_on: "2026-12-16" }, k)).body.replayed).toBe(true);

    const now = (await call("GET", "/business/invoices")).body.invoices.find((i: any) => i.id === invoice.id);
    expect(now).toMatchObject({ status: "part_paid", paid_minor: cedis(100), outstanding_minor: cedis(140) + 6_250 });

    const receipt = await call("GET", `/business/receipts/${paid.body.id}`);
    expect(receipt.body).toMatchObject({ label: "RCT-0003", business: { name: "Akua's Provisions (demo)" }, customer_name: "Yaa Asantewaa Stores", invoice_label: "INV-0004", amount_minor: cedis(100), method: "momo", paid_on: "2026-12-16", cancelled_at: null });

    // Today's summary now includes the payment as a sale.
    const today = await handler({ method: "GET", path: "/business/summary", query: { period: "today" }, headers: { authorization: DEMO_USER }, body: undefined } as ApiRequest);
    expect((today.body as any).sales_minor).toBe(cedis(280));
  });

  it("refuses overpaying and paying before the invoice date", async () => {
    const invoice = (await newInvoice()).body;
    expect((await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(1_000), method: "cash", occurred_on: "2026-12-16" }, key())).body.error).toBe("overpayment");
    expect((await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(1), method: "cash", occurred_on: "2026-12-15" }, key())).body.error).toBe("paid_before_issue");
    expect((await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(1), method: "cash", occurred_on: "2026-12-16" })).body.error).toBe("idempotency_key_required");
  });

  it("cancelling a wrong payment makes the money owed again; the receipt says it was cancelled", async () => {
    const invoice = (await newInvoice()).body;
    const paid = (await call("POST", `/business/invoices/${invoice.id}/payments`, { amount_minor: cedis(50), method: "cash", occurred_on: "2026-12-16" }, key())).body;
    await call("POST", `/business/entries/${paid.id}/void`, { reason: "Recorded on the wrong invoice" });
    const after = (await call("GET", "/business/invoices")).body.invoices.find((i: any) => i.id === invoice.id);
    expect(after).toMatchObject({ status: "unpaid", paid_minor: 0 });
    expect((await call("GET", `/business/receipts/${paid.id}`)).body).toMatchObject({ cancel_reason: "Recorded on the wrong invoice" });
  });

  it("an invoice can be cancelled only with no payments, and is never changed or deleted", async () => {
    const invoices = (await call("GET", "/business/invoices")).body.invoices;
    const partPaid = invoices.find((i: any) => i.status === "part_paid");
    expect((await call("POST", `/business/invoices/${partPaid.id}/cancel`, { reason: "Wrong customer" })).body.error).toBe("has_payments");
    const unpaid = invoices.find((i: any) => i.status === "unpaid");
    const cancelled = await call("POST", `/business/invoices/${unpaid.id}/cancel`, { reason: "Kojo returned the goods" });
    expect(cancelled.body).toMatchObject({ status: "cancelled", outstanding_minor: 0, cancel_reason: "Kojo returned the goods" });
    expect((await call("POST", `/business/invoices/${unpaid.id}/payments`, { amount_minor: cedis(1), method: "cash", occurred_on: "2026-12-16" }, key())).body.error).toBe("invoice_cancelled");
    expect(() => db.prepare("UPDATE business_invoices SET total_minor = 1 WHERE id = ?").run(partPaid.id)).toThrow(/only be cancelled/);
    expect(() => db.prepare("DELETE FROM business_invoice_lines WHERE invoice_id = ?").run(partPaid.id)).toThrow(/cannot be deleted/);
    expect(() => db.prepare("UPDATE business_entries SET invoice_id = NULL WHERE invoice_id = ?").run(partPaid.id)).toThrow(/only be cancelled/);
  });

  it("another user can't see receipts or invoices of this business", async () => {
    const paid = (await call("GET", "/business/invoices")).body.invoices.find((i: any) => i.status === "paid").payments[0];
    await call("PUT", "/business/profile", { name: "Kwame Tailoring", trade: null }, {}, "other");
    expect((await call("GET", `/business/receipts/${paid.entry_id}`, undefined, {}, "other")).status).toBe(404);
    expect((await call("GET", "/business/invoices", undefined, {}, "other")).body.invoices).toEqual([]);
  });
});
