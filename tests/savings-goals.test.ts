/** Savings goals: kept count of what the person puts aside; the app never holds money. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createSavingsGoalsApi } from "../src/server/savings-goals.js";
import { dueDateIn, goalIn, perWeek } from "../app/src/voice/savings.js";

const NOW = new Date("2026-12-22T15:00:00Z");
function setup() {
  const db = openDatabase();
  db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'A', '2026-12-01T00:00:00Z')").run();
  db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u2', 'B', '2026-12-01T00:00:00Z')").run();
  const as = (user: string) => {
    const api = createSavingsGoalsApi({ db, authenticate: () => user, now: () => NOW });
    return async (method: string, path: string, body?: unknown) => (await api({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
  };
  return { db, call: as("u1"), other: as("u2") };
}

describe("savings goals", () => {
  it("keeps a goal, what was put aside and taken out, and never goes below zero", async () => {
    const { db, call, other } = setup();
    const made = await call("POST", "/savings-goals", { name: "School fees", target_minor: 50000, due_on: "2027-03-31" });
    expect(made.status).toBe(201);
    const id = made.body.goal.id;
    expect((await call("POST", `/savings-goals/${id}/entries`, { amount_minor: 5000 })).body.goal.saved_minor).toBe(5000);
    expect((await call("POST", `/savings-goals/${id}/entries`, { amount_minor: -2000 })).body.goal.saved_minor).toBe(3000);
    expect((await call("POST", `/savings-goals/${id}/entries`, { amount_minor: -9000 })).body.error).toBe("more_than_saved");
    // The same name again: a new target, not a second goal.
    expect((await call("POST", "/savings-goals", { name: "school fees", target_minor: 60000 })).body.updated).toBe(true);
    expect((await call("GET", "/savings-goals")).body.goals).toMatchObject([{ name: "School fees", target_minor: 60000, saved_minor: 3000, due_on: null }]);
    // Every change is kept.
    expect((db.prepare("SELECT COUNT(*) AS n FROM savings_entries").get() as { n: number }).n).toBe(2);
    // Someone else can't see or change it.
    expect((await other("GET", "/savings-goals")).body.goals).toEqual([]);
    expect((await other("POST", `/savings-goals/${id}/entries`, { amount_minor: 100 })).status).toBe(404);
    expect((await other("DELETE", `/savings-goals/${id}`)).status).toBe(404);
    expect((await call("DELETE", `/savings-goals/${id}`)).status).toBe(200);
  });

  it("understands goals said plainly", () => {
    expect(goalIn("Save 500 cedis for school fees by March", NOW)).toEqual({ create: { name: "School fees", targetMinor: 50000, dueOn: "2027-03-31" } });
    expect(goalIn("I want to save 1000 for Christmas", NOW)).toEqual({ create: { name: "Christmas", targetMinor: 100000, dueOn: null } });
    expect(goalIn("set a savings goal of 300 for rent by the end of the year", NOW)).toEqual({ create: { name: "Rent", targetMinor: 30000, dueOn: "2026-12-31" } });
    expect(goalIn("I saved 50 for school fees", NOW)).toEqual({ add: { name: "School fees", amountMinor: 5000 } });
    expect(goalIn("add 20 cedis to my Christmas goal", NOW)).toEqual({ add: { name: "Christmas", amountMinor: 2000 } });
    expect(goalIn("I took 20 from my school fees savings", NOW)).toEqual({ add: { name: "School fees", amountMinor: -2000 } });
    expect(goalIn("my goals", NOW)).toEqual({ list: true });
    expect(goalIn("how much have I saved", NOW)).toEqual({ list: true });
    expect(goalIn("delete my school fees goal", NOW)).toEqual({ remove: "School fees" });
    // Not goals.
    expect(goalIn("Send Ama 50 cedis for food", NOW)).toBeNull();
    expect(goalIn("add Ama to my recipients", NOW)).toBeNull();
    expect(goalIn("save 50 every Friday for rent", NOW)).toBeNull();
  });

  it("works out dates and a weekly amount", () => {
    expect(dueDateIn("by 25 December", NOW)).toBe("2026-12-25");
    expect(dueDateIn("by June 1st", NOW)).toBe("2027-06-01");
    expect(dueDateIn("by christmas", new Date("2026-12-26T00:00:00Z"))).toBe("2027-12-25");
    expect(dueDateIn("in 4 weeks", NOW)).toBe("2027-01-19");
    expect(perWeek({ target_minor: 50000, saved_minor: 10000, due_on: "2027-01-19" }, NOW)).toBe(10000);
    expect(perWeek({ target_minor: 50000, saved_minor: 50000, due_on: "2027-01-19" }, NOW)).toBeNull();
  });
});

describe("goals in Twi", () => {
  it("'Me botaeɛ' lists them", () => expect(goalIn("Me botaeɛ")).toEqual({ list: true }));
});
