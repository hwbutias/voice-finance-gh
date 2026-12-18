/** The Activity store against the real dev API: history, and recovery after the app was closed. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiClient } from "../api/client";
import { ApiActivityStore, LocalActivityStore, rowStatus } from "./store";

const TOKEN = "test-token-0123456789abcdef0123456789";
let server: Server;
let client: ApiClient;

beforeEach(async () => {
  const db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  client = new ApiClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { Authorization: `Bearer ${TOKEN}` });
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** A payment the network hasn't settled yet. */
async function pendingPayment(): Promise<string> {
  const prepared = await client.call<{ id: string; fee_minor: number }>(
    "POST",
    "/transactions/prepare",
    { source_account_id: "telecel-cash-main", recipient_phone: "0558800487", amount_minor: 1000 },
    { "Idempotency-Key": "activity-test-1" },
  );
  if (!prepared.ok) throw new Error(prepared.message);
  const id = prepared.body.id;
  await client.call("POST", `/transactions/${id}/confirm`, { amount_minor: 1000, fee_minor: prepared.body.fee_minor });
  await client.call("POST", `/transactions/${id}/authorise`);
  await client.call("POST", `/dev/transactions/${id}/approve`);
  await client.call("POST", `/dev/transactions/${id}/next-outcome`, { outcome: "pending" });
  await client.call("POST", `/transactions/${id}/submit`);
  return id;
}

describe("ApiActivityStore", () => {
  it("starts empty, then shows a sent payment", async () => {
    const store = new ApiActivityStore(client);
    await store.load();
    expect(store.getState()).toMatchObject({ loaded: true, items: [], recovery: null });
    const id = await pendingPayment();
    await store.load();
    expect(store.getState().items).toEqual([expect.objectContaining({ id, title: "Ama Mensah", subtitle: "Telecel Cash", status: "pending", amount: -1050 })]);
    expect(store.getState().recovery).toEqual({ checked: 1, finished: 0, stillWaiting: 1, unreachable: 0 });
  });

  it("finds out what happened while the app was closed", async () => {
    const id = await pendingPayment();
    await client.call("POST", `/dev/transactions/${id}/settle/successful`);
    const store = new ApiActivityStore(client);
    await store.load();
    expect(store.getState().recovery).toEqual({ checked: 1, finished: 1, stillWaiting: 0, unreachable: 0 });
    expect(store.getState().payments[id]?.status).toBe("successful");
  });

  it("checks one payment on request", async () => {
    const id = await pendingPayment();
    const store = new ApiActivityStore(client);
    await store.load();
    await client.call("POST", `/dev/transactions/${id}/settle/failed`);
    await store.checkStatus(id);
    expect(store.getState().items[0]?.status).toBe("failed");
  });
});

describe("rows", () => {
  it("map exact statuses to the three a row shows", () => {
    expect(rowStatus("successful")).toBe("successful");
    expect(rowStatus("reversed")).toBe("failed");
    // Called off before anything moved: neutral, not an error.
    expect(rowStatus("cancelled")).toBe("cancelled");
    expect(rowStatus("unknown")).toBe("pending");
    expect(rowStatus("disputed")).toBe("pending");
  });

  it("the local demo list is labelled demo", () => {
    expect(new LocalActivityStore().getState()).toMatchObject({ source: "demo", loaded: true });
  });
});

it("keeps the 'finished while closed' count when the Activity tab checks again", async () => {
  const id = await pendingPayment();
  await client.call("POST", `/dev/transactions/${id}/settle/successful`);
  const store = new ApiActivityStore(client);
  await store.load(); // app opens
  await store.load(); // Activity tab opens
  expect(store.getState().recovery).toMatchObject({ finished: 1, stillWaiting: 0 });
});

describe("bills in activity", () => {
  it("names the biller, not the customer", async () => {
    const { toItem } = await import("./store");
    const item = toItem({
      id: "tx_b",
      status: "successful",
      amount_minor: 5000,
      fee_minor: 50,
      total_minor: 5050,
      source: { account_id: "mtn-momo-main", name: "MTN MoMo", masked: "024 ••• 1250" },
      recipient: { name: "Akua Asantewaa", network: "ECG Prepaid", phone_masked: null },
      provider_reference: "R1",
      retry_safe: false,
      next_step: null,
      history: [],
      created_at: "2026-12-16T10:00:00Z",
      updated_at: "2026-12-16T10:00:00Z",
      bill: { biller_name: "ECG Prepaid", customer_name: "Akua Asantewaa", reference_masked: "••• 7890", bundle: null, token: { value: "1234 5678 9012 3456 7890" } },
    });
    expect(item).toMatchObject({ title: "ECG Prepaid", amount: -5050 });
  });
});

describe("approving a transfer step by step (automatic transfers that ask each time)", () => {
  async function prepared(key: string): Promise<string> {
    const r = await client.call<{ id: string }>(
      "POST",
      "/transactions/prepare",
      { source_account_id: "telecel-cash-main", recipient_phone: "0558800487", amount_minor: 1000 },
      { "Idempotency-Key": key },
    );
    if (!r.ok) throw new Error(r.message);
    return r.body.id;
  }

  it("confirms, waits for the phone approval, then sends once approved", async () => {
    const id = await prepared("approve-step-1");
    const store = new ApiActivityStore(client);
    await store.open(id);
    expect(store.getState().payments[id]?.status).toBe("awaiting_confirmation");

    const asked = await store.confirmTransfer(id);
    expect(asked).toMatchObject({ ok: true });
    expect(store.getState().payments[id]?.status).toBe("awaiting_authentication");

    // Not approved on the phone yet: nothing is sent.
    const early = await store.submitTransfer(id);
    expect(early).toMatchObject({ ok: true, waiting: true });
    expect(store.getState().payments[id]?.status).toBe("awaiting_authentication");

    await client.call("POST", `/dev/transactions/${id}/approve`);
    const sent = await store.submitTransfer(id);
    expect(sent.ok).toBe(true);
    expect(store.getState().payments[id]?.status).toBe("successful");
  });

  it("can be called off before it is sent", async () => {
    const id = await prepared("approve-step-2");
    const store = new ApiActivityStore(client);
    await store.open(id);
    expect((await store.cancelTransfer(id)).ok).toBe(true);
    expect(store.getState().payments[id]?.status).toBe("cancelled");
  });

  it("the offline store never pretends to approve", async () => {
    expect(await new LocalActivityStore().confirmTransfer()).toMatchObject({ ok: false, error: "not_available" });
  });
});
