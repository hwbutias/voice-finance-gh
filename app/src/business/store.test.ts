/** Business mode's stores: in the browser, and against the real dev API server. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { periodRange, summarizeBusiness } from "../../../src/business.js";
import { openDatabase, type Database } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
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
    const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : r.headers.authorization === "Bearer new-user" ? "new-user" : null));
    db.prepare("INSERT INTO users (id, display_name, preferred_language, created_at) VALUES ('new-user', 'Esi', 'en', ?)").run(new Date().toISOString());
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
});
