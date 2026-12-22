/** Activity for payments made in the person's own network or bank menu. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createMenuActivityApi } from "../src/server/menu-activity.js";

function setup() {
  const db = openDatabase();
  db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'A', '2026-12-01T00:00:00Z'), ('u2', 'B', '2026-12-01T00:00:00Z')").run();
  const api = createMenuActivityApi({ db, authenticate: (r) => (r.headers.authorization as string) || null, now: () => new Date("2026-12-22T15:00:00Z") });
  return async (method: string, path: string, body?: unknown, who = "u1") => (await api({ method, path, query: {}, headers: { authorization: who }, body } as ApiRequest)) as { status: number; body: any };
}
const send = { kind: "send", provider: "MTN MoMo", code: "*170#", amount_minor: 2000, counterparty: "0244123456", reference: "Food" };

describe("menu activity", () => {
  it("records a started payment, then the network's own answer", async () => {
    const call = setup();
    const made = await call("POST", "/menu-activity", send);
    expect(made.status).toBe(201);
    expect((await call("GET", "/menu-activity")).body.activity[0]).toMatchObject({ kind: "send", amount_minor: 2000, status: "started" });
    expect((await call("PATCH", `/menu-activity/${made.body.id}`, { status: "successful", by: "network", text: "Payment of GHS 20.00 to AMA MENSAH successful." })).status).toBe(200);
    expect((await call("GET", "/menu-activity")).body.activity[0]).toMatchObject({ status: "successful", status_by: "network", network_text: "Payment of GHS 20.00 to AMA MENSAH successful." });
    // The person can't overwrite the network's answer.
    expect((await call("PATCH", `/menu-activity/${made.body.id}`, { status: "failed", by: "person" })).status).toBe(409);
  });

  it("the person can say how it went; each person sees only their own", async () => {
    const call = setup();
    const made = await call("POST", "/menu-activity", send);
    expect((await call("PATCH", `/menu-activity/${made.body.id}`, { status: "failed", by: "person" })).status).toBe(200);
    expect((await call("GET", "/menu-activity", undefined, "u2")).body.activity).toEqual([]);
    expect((await call("PATCH", `/menu-activity/${made.body.id}`, { status: "successful", by: "person" }, "u2")).status).toBe(404);
  });

  it("refuses a PIN or code, a bad code, and anything without sign-in", async () => {
    const call = setup();
    expect((await call("POST", "/menu-activity", { ...send, reference: "my pin 1234" })).status).toBe(400);
    expect((await call("POST", "/menu-activity", { ...send, code: "tel:123" })).status).toBe(400);
    expect((await call("POST", "/menu-activity", send, "")).status).toBe(401);
  });
});

describe("menu payments count in spending insights", () => {
  it("each kind maps to a movement; loans and payments with no amount don't count as spending", async () => {
    const { menuMovements } = await import("../src/server/insights.js");
    const db = openDatabase();
    db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'A', '2026-12-01T00:00:00Z')").run();
    const add = (id: string, kind: string, amount: number | null, counterparty: string | null, status: string) =>
      db.prepare("INSERT INTO menu_activity (id, user_id, kind, provider, code, amount_minor, counterparty, status, created_at, updated_at) VALUES (?, 'u1', ?, 'MTN MoMo', '*170#', ?, ?, ?, '2026-12-22T10:00:00Z', '2026-12-22T10:00:00Z')").run(id, kind, amount, counterparty, status);
    add("a", "send", 2000, "0244123456", "successful");
    add("b", "bill", 5000, "ECG 0123456789", "started");
    add("c", "loan", 10000, null, "successful");
    add("d", "data", null, null, "successful");
    add("e", "cash_in", 3000, null, "failed");
    const m = menuMovements(db, "u1");
    expect(m.map((x) => [x.kind, x.amount, x.status, x.direction, x.billCategory])).toEqual([
      ["send", 2000, "done", "out", null],
      ["bill", 5000, "pending", "out", "electricity"],
      ["cash_in", 3000, "failed", "in", null],
    ]);
    expect(m.every((x) => !x.demo)).toBe(true);
  });
});

import { referenceCategory } from "../src/server/insights.js";
describe("what a menu payment was for, from its reference", () => {
  it("food, transport, rent, school fees…; nothing guessed otherwise", () => {
    expect(referenceCategory("Food")).toBe("food");
    expect(referenceCategory("trotro fare")).toBe("transport");
    expect(referenceCategory("Rent")).toBe("housing");
    expect(referenceCategory("School fees")).toBe("education");
    expect(referenceCategory("Gift")).toBe("giving");
    expect(referenceCategory("INV-1043")).toBeNull();
    expect(referenceCategory(null)).toBeNull();
  });
});
