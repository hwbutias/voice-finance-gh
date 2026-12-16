/** The Bills flow, against the in-browser demo and against the real dev API server. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { openDatabase } from "../../../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiBills } from "./api-backend";
import { BillsFlow, LocalBills, STILL_WAITING_BILL, type BillsBackend } from "./store";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

const TOKEN = "test-token-0123456789abcdef0123456789";
let server: Server | null = null;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function apiBackend(): Promise<BillsBackend> {
  const db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  return new ApiBills({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, headers: { Authorization: `Bearer ${TOKEN}` } });
}

const backends: [string, () => Promise<BillsBackend>][] = [
  ["local", async () => new LocalBills(memory())],
  ["api", apiBackend],
];

describe.each(backends)("bills flow (%s)", (_name, make) => {
  let flow: BillsFlow;
  beforeEach(async () => {
    server = null;
    flow = new BillsFlow(await make());
    expect(await flow.load()).toBe(true);
  });

  it("prepaid electricity: check the meter, confirm, approve on the provider prompt, get a DEMO token", async () => {
    expect(flow.getState().billers.length).toBeGreaterThan(5);
    expect(flow.getState().accounts.map((a) => a.id)).toContain("mtn-momo-main");

    flow.choose("ecg-prepaid");
    flow.setReference("0123 4567 890");
    expect(await flow.lookUp()).toBe(true);
    expect(flow.getState().lookup).toEqual({ referenceMasked: "••• 7890", customerName: "Akua Asantewaa", outstanding: null });

    expect(await flow.prepare({ sourceAccountId: "mtn-momo-main", amount: cedis(50) })).toBe(true);
    const quoted = flow.getState().payment!;
    expect(flow.getState().step).toBe("confirm");
    expect(quoted).toMatchObject({ status: "awaiting_confirmation", amount: 5000, billerName: "ECG Prepaid", customerName: "Akua Asantewaa", token: null });

    expect(await flow.confirm()).toBe(true);
    expect(flow.getState().step).toBe("approve");
    expect(flow.getState().payment!.instructions).toMatch(/never asks for your PIN/);

    // Too early: still waiting on the provider's prompt.
    expect(await flow.submit()).toBe(false);
    expect(flow.getState().error).toBe(STILL_WAITING_BILL);

    await flow.backend.approveDemo(flow.getState().payment!);
    expect(await flow.submit()).toBe(true);
    const done = flow.getState();
    expect(done.step).toBe("done");
    expect(done.payment).toMatchObject({ status: "successful" });
    expect(done.payment!.token).toMatch(/^\d{4}( \d{4}){4}$/);

    // BILL-05: the receipt, issued once and the same every time.
    const receipt = await flow.receipt();
    expect(receipt).toMatchObject({
      kind: "bill",
      amount_minor: 5000,
      to: { name: "Akua Asantewaa", masked: "••• 7890", via: "ECG Prepaid" },
      bill: { biller_name: "ECG Prepaid", token: done.payment!.token },
      from: { name: "MTN MoMo" },
      demo: true,
    });
    expect(receipt!.number).toMatch(/^RC-\d{8}-\d{6}$/);
    expect(await flow.receipt()).toEqual(receipt);
    expect(JSON.stringify(receipt)).not.toContain("01234567890");
  });

  it("data bundles, wrong references and declines", async () => {
    flow.choose("telecel-airtime");
    flow.setReference("024 412 3456");
    expect(await flow.lookUp()).toBe(false);
    expect(flow.getState().error).toMatch(/on MTN, not Telecel/);

    flow.choose("mtn-data");
    flow.setReference("024 412 3456");
    expect(await flow.prepare({ sourceAccountId: "mtn-momo-main", bundleId: "mtn-1gb" })).toBe(true);
    expect(flow.getState().payment).toMatchObject({ amount: 1000, bundleLabel: "1 GB · 30 days", token: null });

    await flow.confirm();
    await flow.backend.declineDemo(flow.getState().payment!);
    await flow.submit();
    expect(flow.getState().payment!.status).toBe("failed");
  });

  it("saves a biller, pays from it, removes it; going back cancels the unsent payment", async () => {
    flow.choose("ghana-water");
    flow.setReference("2001234567");
    await flow.lookUp();
    expect(flow.getState().lookup!.outstanding).toBe(6720);
    expect(await flow.prepare({ sourceAccountId: "telecel-cash-main", amount: flow.getState().lookup!.outstanding! })).toBe(true);
    await flow.edit();
    expect(flow.getState()).toMatchObject({ step: "details", payment: null, reference: "2001234567" });

    expect(await flow.saveBiller("Water")).toBe(true);
    expect(flow.getState().saved).toEqual([expect.objectContaining({ billerName: "Ghana Water", nickname: "Water", referenceMasked: "••• 4567" })]);

    await flow.restart();
    const savedId = flow.getState().saved[0]!.id;
    await flow.chooseSaved(savedId);
    expect(flow.getState().lookup?.customerName).toBe("Akua Asantewaa");
    expect(await flow.prepare({ sourceAccountId: "telecel-cash-main", amount: cedis(20) })).toBe(true);
    expect(flow.getState().payment!.billerName).toBe("Ghana Water");

    await flow.removeSaved(savedId);
    expect(flow.getState().saved).toEqual([]);
  });

  it("explains a low balance in plain words", async () => {
    flow.choose("ecg-postpaid");
    flow.setReference("0102030405");
    expect(await flow.prepare({ sourceAccountId: "at-money-main", amount: cedis(4_000) })).toBe(false);
    expect(flow.getState().error).toBeTruthy();
    expect(flow.getState().step).toBe("details");
  });
});

describe.each(backends)("cheapest account for a bill (ROUTE-001, %s)", (_name, make) => {
  it("compares every account's fee, picks none by itself, and the confirmation says where the money comes from", async () => {
    server = null;
    const flow = new BillsFlow(await make());
    await flow.load();
    flow.choose("ecg-prepaid");
    flow.setReference("0123 4567 890");
    await flow.lookUp();
    expect(await flow.compare({ amount: cedis(300) })).toBe("gcb-savings");
    expect(flow.getState().routes!.map((r) => [r.accountId, r.fee, r.status])).toEqual([
      ["gcb-savings", 150, "ok"],
      ["mtn-momo-main", 300, "ok"],
      ["telecel-cash-main", 300, "ok"],
      ["at-money-main", null, "insufficient"],
    ]);
    expect(flow.getState().payment).toBeNull();
    expect(await flow.prepare({ sourceAccountId: "gcb-savings", amount: cedis(300) })).toBe(true);
    expect(flow.getState().paidFrom).toEqual({ name: "GCB Savings", cheapest: true, usable: 3, arrival: "within_minutes" });
    expect(flow.getState().payment).toMatchObject({ fee: 150 });
    // A different amount than compared: no claim about the cheapest.
    await flow.edit();
    expect(await flow.prepare({ sourceAccountId: "mtn-momo-main", amount: cedis(20) })).toBe(true);
    expect(flow.getState().paidFrom).toEqual({ name: "MTN MoMo", cheapest: false, usable: 0, arrival: null });
  });
});

describe("starting from the assistant (PRD §10.4 hand-off)", () => {
  it("airtime: only airtime billers, with the number and amount filled in", async () => {
    const flow = new BillsFlow(new LocalBills(memory()));
    flow.prefill({ category: "airtime", billerWords: null, reference: "0244123456", amount: cedis(20) });
    await flow.load();
    expect(flow.getState()).toMatchObject({ step: "choose", only: ["mtn-airtime", "telecel-airtime", "at-airtime"], prefillAmount: 2000 });
    flow.choose("mtn-airtime");
    expect(flow.getState()).toMatchObject({ step: "details", reference: "0244123456" });
    expect(await flow.lookUp()).toBe(true);
    flow.showAll();
  });

  it("'pay my internet bill': straight to the one biller, or to the saved one", async () => {
    const storage = memory();
    const flow = new BillsFlow(new LocalBills(storage));
    flow.prefill({ category: null, billerWords: "internet", reference: null, amount: null });
    await flow.load();
    expect(flow.getState()).toMatchObject({ step: "details", billerId: "surfline", savedId: null });

    await flow.backend.save("surfline", "55123456", "Home wifi");
    flow.prefill({ category: null, billerWords: "internet", reference: null, amount: null });
    await flow.load();
    expect(flow.getState()).toMatchObject({ step: "details", billerId: "surfline", savedId: expect.any(String) });
    expect(flow.getState().lookup?.customerName).toBe("Akua Asantewaa");

    // "light" could be prepaid or postpaid: the user chooses.
    flow.prefill({ category: null, billerWords: "light", reference: "01234567890", amount: cedis(50) });
    await flow.load();
    expect(flow.getState()).toMatchObject({ step: "choose", only: ["ecg-prepaid", "ecg-postpaid"] });
    // "using whichever account charges the lowest fee" is remembered for the Bills screen.
    flow.prefill({ category: null, billerWords: "electricity", reference: null, amount: null, cheapest: true });
    await flow.load();
    expect(flow.getState().cheapestAsked).toBe(true);
    // Restarting forgets the request.
    await flow.restart();
    expect(flow.getState()).toMatchObject({ only: null, prefillReference: null, prefillAmount: null, cheapestAsked: false });
  });
});
