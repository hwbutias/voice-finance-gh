/** Insights stores: in the browser, and against the real dev API server. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiInsights, LocalInsights } from "./store";

const NOW = new Date("2026-12-16T15:00:00Z");

describe("in the browser", () => {
  it("works out this month from DEMO history, and switches period", async () => {
    const store = new LocalInsights(() => NOW);
    const s = store.getState();
    expect(s.summary?.totals.moneyOut).toBe(cedis(3_284));
    expect(s.movements[0]!.at >= s.movements.at(-1)!.at).toBe(true);
    await store.load("last_month");
    expect(store.getState().summary?.range).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("corrects a category and puts it back", async () => {
    const store = new LocalInsights(() => NOW);
    const mother = store.getState().movements.find((m) => m.counterparty?.includes("mother"))!;
    expect(await store.correct(mother.id, "food")).toBe(true);
    expect(store.getState().movements.find((m) => m.id === mother.id)).toMatchObject({ category: "food", corrected: true });
    expect(store.getState().summary?.spending.find((c) => c.category === "food")?.amount).toBe(cedis(300));
    expect(await store.correct(mother.id, "income")).toBe(false);
    expect(await store.correct(mother.id, null)).toBe(true);
    expect(store.getState().movements.find((m) => m.id === mother.id)?.category).toBe("people");
  });
});

describe("over the API", () => {
  let server: Server;
  let base: string;
  beforeEach(async () => {
    const db = openDatabase();
    seedDemoData(db, new Date());
    server = await serve(createDevServer(db, (r) => (r.headers.authorization === "Bearer t" ? DEMO_USER : null)).handler, 0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("loads the same numbers the core works out, and saves corrections", async () => {
    const store = new ApiInsights({ baseUrl: base, headers: { Authorization: "Bearer t" } });
    expect(await store.load("month")).toBe(true);
    const local = new LocalInsights().getState().summary!;
    expect(store.getState().summary?.totals).toEqual(local.totals);
    expect(store.getState().summary?.gaps).toEqual(local.gaps);
    const first = store.getState().movements.find((m) => m.direction === "out" && m.status === "done")!;
    expect(await store.correct(first.id, "health")).toBe(true);
    expect(store.getState().movements.find((m) => m.id === first.id)).toMatchObject({ category: "health", corrected: true });
  });
  it("says so when signed out", async () => {
    const store = new ApiInsights({ baseUrl: base });
    expect(await store.load()).toBe(false);
    expect(store.getState().error).toBeTruthy();
  });
});
