/** Business mode's stores: in the browser, and against the real dev API server. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { periodRange, summarizeBusiness } from "../../../src/business.js";
import { openDatabase, type Database } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { DEMO_STAFF } from "../../../src/business-demo.js";
import { serve } from "../../../src/server/http.js";
import { ApiBusiness, LocalBusiness, type NewEntry } from "./store";

const NOW = new Date("2026-12-16T15:00:00Z");
const expense: NewEntry = { kind: "expense", amount: cedis(60), category: "transport", method: "cash", note: "Taxi with stock", occurredOn: "2026-12-16" };

describe("in the browser", () => {
  it("starts with the DEMO shop and its records", () => {
    const s = new LocalBusiness(() => NOW).getState();
    expect(s.profile?.name).toBe("Akua's Provisions (demo)");
    expect(s.entries[0]?.occurredOn).toBe("2026-12-16");
    expect(summarizeBusiness(s.entries, periodRange("today", NOW), NOW).net).toBe(cedis(165));
  });

  it("records, refuses and cancels", async () => {
    const store = new LocalBusiness(() => NOW);
    expect(await store.record(expense)).toBe(true);
    const made = store.getState().entries.find((e) => e.note === "Taxi with stock")!;
    expect(summarizeBusiness(store.getState().entries, periodRange("today", NOW), NOW).expenses).toBe(cedis(75));
    expect(await store.record({ ...expense, occurredOn: "2026-12-17" })).toBe(false);
    expect(store.getState().error).toMatch(/future/);
    expect(await store.cancel(made.id, "Recorded twice")).toBe(true);
    expect(store.getState().entries.find((e) => e.id === made.id)?.voidReason).toBe("Recorded twice");
    expect(await store.cancel(made.id, "again")).toBe(false);
  });

  it("without demo data, asks for a profile first", async () => {
    const store = new LocalBusiness(() => NOW, { demo: false });
    expect(store.getState().profile).toBeNull();
    expect(await store.saveProfile("A", null)).toBe(false);
    expect(await store.saveProfile("Esi's Chop Bar", "Food")).toBe(true);
    expect(store.getState().profile).toMatchObject({ name: "Esi's Chop Bar", trade: "Food" });
  });
});

describe("over the API", () => {
  const TOKEN = "test-token-0123456789abcdef0123456789";
  let db: Database;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    db = openDatabase();
    seedDemoData(db, new Date());
    const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : r.headers.authorization === "Bearer new-user" ? "new-user" : r.headers.authorization === "Bearer kofi" ? "kofi" : null));
    db.prepare("INSERT INTO users (id, display_name, preferred_language, created_at) VALUES ('new-user', 'Esi', 'en', ?)").run(new Date().toISOString());
    db.prepare("INSERT INTO users (id, display_name, preferred_language, created_at, phone_e164) VALUES ('kofi', 'Kofi', 'en', ?, ?)").run(new Date().toISOString(), DEMO_STAFF.phoneE164);
    server = await serve(handler, 0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("loads the demo business, records and cancels", async () => {
    const store = new ApiBusiness({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(await store.load()).toBe(true);
    expect(store.getState().profile?.name).toBe("Akua's Provisions (demo)");
    const before = store.getState().entries.length;
    const today = new Date().toISOString().slice(0, 10);
    expect(await store.record({ ...expense, occurredOn: today })).toBe(true);
    expect(store.getState().entries).toHaveLength(before + 1);
    const made = store.getState().entries[0]!;
    expect(made.note).toBe("Taxi with stock");
    expect(await store.cancel(made.id, "Recorded twice")).toBe(true);
    // A fresh load gives the same records.
    const again = new ApiBusiness({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
    await again.load();
    expect(again.getState().entries.find((e) => e.id === made.id)?.voidReason).toBe("Recorded twice");
    expect(await store.record({ ...expense, category: "goods" })).toBe(false);
    expect(store.getState().error).toMatch(/categor/);
  });

  it("a new user has no business until they set one up", async () => {
    const store = new ApiBusiness({ baseUrl: base, headers: { Authorization: "Bearer new-user" } });
    expect(await store.load()).toBe(true);
    expect(store.getState()).toMatchObject({ profile: null, entries: [], loaded: true });
    expect(await store.saveProfile("Esi's Chop Bar", null)).toBe(true);
    expect(store.getState().profile?.name).toBe("Esi's Chop Bar");
  });

  it("the owner loads, adds and removes staff", async () => {
    const store = new ApiBusiness({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
    await store.load();
    expect(store.getState()).toMatchObject({ role: "owner", self: null });
    expect(store.getState().staff.map((m) => m.name)).toEqual([DEMO_STAFF.name]);
    expect(store.getState().entries.filter((e) => e.recordedBy !== null)).toHaveLength(2);
    expect(await store.addStaff("Yaa", "027 700 1122", "clerk")).toBe(true);
    expect(await store.addStaff("Yaa again", "0277001122", "clerk")).toBe(false);
    expect(store.getState().error).toMatch(/already on your staff/);
    const yaa = store.getState().staff.find((m) => m.name === "Yaa")!;
    expect(yaa.phoneE164).toBe("+233277001122");
    expect(await store.removeStaff(yaa.id)).toBe(true);
    expect(store.getState().staff.find((m) => m.id === yaa.id)?.removedAt).not.toBeNull();
  });

  it("a Sales clerk gets only their own records and can record", async () => {
    const store = new ApiBusiness({ baseUrl: base, headers: { Authorization: "Bearer kofi" } });
    expect(await store.load()).toBe(true);
    const s = store.getState();
    expect(s).toMatchObject({ role: "clerk", self: { name: DEMO_STAFF.name }, customers: [], invoices: [], staff: [], error: null });
    expect(s.entries).toHaveLength(2);
    const today = new Date().toISOString().slice(0, 10);
    expect(await store.record({ ...expense, occurredOn: today })).toBe(true);
    expect(store.getState().entries).toHaveLength(3);
    expect(await store.cancel(store.getState().entries[0]!.id, "Wrong amount")).toBe(false);
    expect(store.getState().error).toMatch(/owner/);
  });
});

describe("staff in the browser", () => {
  it("the owner keeps a staff list on this device", async () => {
    const store = new LocalBusiness(() => NOW);
    expect(store.getState().staff).toHaveLength(1);
    expect(await store.addStaff("Ama", "055 123 4567", "clerk")).toBe(true);
    expect(await store.addStaff("A", "055 123 4568", "clerk")).toBe(false);
    const ama = store.getState().staff.find((m) => m.name === "Ama")!;
    expect(await store.removeStaff(ama.id)).toBe(true);
    expect(await store.removeStaff(ama.id)).toBe(false);
  });
});

describe("invoices in the browser", () => {
  it("demo invoices, a new customer and invoice, a payment with a receipt, and the texts to share", async () => {
    const { invoiceState } = await import("../../../src/business-invoices.js");
    const { paymentRequestText, receiptText } = await import("./messages");
    const { STRINGS } = await import("../i18n");
    const store = new LocalBusiness(() => NOW);
    expect(store.getState().invoices.map((i) => invoiceState(i, store.getState().entries, NOW).status)).toEqual(["part_paid", "unpaid", "paid"]);

    const customer = (await store.addCustomer("Abena Boutique", "055 123 4567"))!;
    expect(await store.addCustomer(" abena boutique ", null)).toEqual(customer);
    const invoice = (await store.createInvoice({
      customerId: customer.id,
      category: "goods",
      lines: [{ description: "Rice (5 kg)", quantity: 4, unitPrice: cedis(60) }],
      issuedOn: "2026-12-16",
      dueOn: "2026-12-20",
      paymentNote: "MoMo 024 412 3456 (Akua)",
    }))!;
    expect(invoice.number).toBe(4);
    const payment = (await store.recordPayment(invoice.id, { amount: cedis(100), method: "momo", occurredOn: "2026-12-16" }))!;
    expect(payment.receiptNumber).toBe(3);
    expect(await store.recordPayment(invoice.id, { amount: cedis(500), method: "momo", occurredOn: "2026-12-16" })).toBeNull();
    expect(await store.cancelInvoice(invoice.id, "Wrong customer")).toBe(false);

    const profile = store.getState().profile!;
    const request = paymentRequestText(STRINGS.en, profile, invoice, customer, store.getState().entries, NOW);
    expect(request).toBe(
      [
        "Hello Abena Boutique, this is Akua's Provisions (demo).",
        "Invoice INV-0004 from Wed 16 Dec: GH₵240.00.",
        "- Rice (5 kg) × 4: GH₵240.00",
        "Paid so far: GH₵100.00.",
        "Amount due: GH₵140.00, by Sun 20 Dec.",
        "How to pay: MoMo 024 412 3456 (Akua)",
        "Thank you.",
      ].join("\n"),
    );
    expect(receiptText(STRINGS.en, profile, payment, invoice, customer)).toBe(
      ["Akua's Provisions (demo)", "Receipt RCT-0003", "Received from Abena Boutique: GH₵100.00 by Mobile money on Wed 16 Dec.", "For invoice INV-0004 (total GH₵240.00)."].join("\n"),
    );
  });
});
