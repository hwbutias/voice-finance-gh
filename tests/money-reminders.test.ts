/** Money reminders: the real-mode stand-in for automatic rules. Reminds; never sends money. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import { describeSchedule, nextAt, reminderIn } from "../src/money-reminders.js";
import type { ApiRequest } from "../src/server/http.js";
import { createRemindersApi } from "../src/server/money-reminders.js";
import type { StoredNotification } from "../src/notifications.js";

describe("understanding a reminder", () => {
  it("every Friday at 6pm", () => {
    expect(reminderIn("Remind me to send Ama 50 cedis every Friday at 6pm")).toEqual({ request: "Send Ama 50 cedis", schedule: { kind: "weekly", day: 5, hour: 18, minute: 0 } });
  });
  it("on the 1st of every month (9:00 when no time is said)", () => {
    expect(reminderIn("Every month on the 1st send 500 cedis to my landlord")).toEqual({ request: "Send 500 cedis to my landlord", schedule: { kind: "monthly", day: 1, hour: 9, minute: 0 } });
    expect(reminderIn("remind me to pay ECG 100 cedis on the 5th of every month at 7:30 am")?.schedule).toEqual({ kind: "monthly", day: 5, hour: 7, minute: 30 });
  });
  it("every morning, daily", () => {
    expect(reminderIn("send my mum 20 cedis every morning")).toEqual({ request: "Send my mum 20 cedis", schedule: { kind: "daily", day: null, hour: 8, minute: 0 } });
  });
  it("the request keeps no leftover words ('of', a leading 'to')", () => {
    expect(reminderIn("remind me to pay ECG on the 25th of every month")?.request).toBe("Pay ECG");
    expect(reminderIn("remind me every Friday to pay my susu 50")?.request).toBe("Pay my susu 50");
  });
  it("a bill's due day: reminded the day before, every month", () => {
    expect(reminderIn("My DStv is due on the 12th")).toEqual({ request: "Pay my DStv bill", schedule: { kind: "monthly", day: 11, hour: 9, minute: 0 } });
    expect(reminderIn("ECG bill is due on the 25th of every month")).toEqual({ request: "Pay my ECG bill", schedule: { kind: "monthly", day: 24, hour: 9, minute: 0 } });
    // Due on the 1st: the 28th before (monthly days stop at 28 so no month is skipped).
    expect(reminderIn("my rent is due on the 1st")).toEqual({ request: "Pay my rent", schedule: { kind: "monthly", day: 28, hour: 9, minute: 0 } });
    expect(reminderIn("my rent is due on the 40th")).toBeNull();
  });
  it("one date named with its month: the next one", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    expect(reminderIn("remind me to pay school fees on 10 January", now)).toEqual({ request: "Pay school fees", schedule: { kind: "once", day: null, on: "2027-01-10", hour: 9, minute: 0 } });
    expect(reminderIn("remind me to send Ama 50 on December 31st at 6pm", now)).toEqual({ request: "Send Ama 50", schedule: { kind: "once", day: null, on: "2026-12-31", hour: 18, minute: 0 } });
    expect(reminderIn("remind me to pay rent on 31 February", now)).toBeNull();
  });
  it("a plain request, or a repeat without a payment, is not a reminder", () => {
    expect(reminderIn("Send Ama 50 cedis")).toBeNull();
    expect(reminderIn("remind me every Friday")).toBeNull();
    expect(reminderIn("send 50 on the 31st of every month")).toBeNull();
  });
});

describe("when it comes next (Ghana time is UTC)", () => {
  const wed = new Date("2026-12-23T10:00:00Z"); // a Wednesday
  it("weekly, daily, monthly", () => {
    expect(nextAt({ kind: "weekly", day: 5, hour: 18, minute: 0 }, wed).toISOString()).toBe("2026-12-25T18:00:00.000Z");
    expect(nextAt({ kind: "daily", day: null, hour: 8, minute: 0 }, wed).toISOString()).toBe("2026-12-24T08:00:00.000Z");
    expect(nextAt({ kind: "monthly", day: 1, hour: 9, minute: 0 }, wed).toISOString()).toBe("2027-01-01T09:00:00.000Z");
    expect(nextAt({ kind: "weekly", day: 3, hour: 10, minute: 0 }, wed).toISOString()).toBe("2026-12-30T10:00:00.000Z");
  });
  it("is said plainly", () => {
    expect(describeSchedule({ kind: "weekly", day: 5, hour: 18, minute: 0 }, true)).toBe("every Friday at 18:00");
    expect(describeSchedule({ kind: "monthly", day: 1, hour: 9, minute: 0 }, true)).toBe("on the 1st of every month at 09:00");
  });
});

describe("the server", () => {
  function setup() {
    const db = openDatabase();
    db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'Test', '2026-12-01T00:00:00Z')").run();
    let clock = new Date("2026-12-23T10:00:00Z");
    const sent: Array<{ userId: string; notice: StoredNotification }> = [];
    const api = createRemindersApi({ db, authenticate: (r) => (r.headers.authorization === "u1" ? "u1" : null), now: () => clock, notify: async (userId, notice) => (sent.push({ userId, notice }), 1) });
    const call = async (method: string, path: string, body?: unknown, who = "u1") => (await api.handler({ method, path, query: {}, headers: { authorization: who }, body } as ApiRequest)) as { status: number; body: any };
    return { api, call, sent, set: (iso: string) => (clock = new Date(iso)) };
  }
  const friday = { kind: "weekly", day: 5, hour: 18, minute: 0 };

  it("saves, lists and deletes the user's own reminders", async () => {
    const { call } = setup();
    const made = await call("POST", "/reminders", { request: "Send Ama 50 cedis", schedule: friday });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ reminder: { request: "Send Ama 50 cedis", next_at: "2026-12-25T18:00:00.000Z" }, alerts_on: false });
    expect((await call("GET", "/reminders")).body.reminders).toHaveLength(1);
    expect((await call("GET", "/reminders", undefined, "someone-else")).status).toBe(401);
    expect((await call("DELETE", `/reminders/${made.body.reminder.id}`)).status).toBe(200);
    expect((await call("GET", "/reminders")).body.reminders).toHaveLength(0);
  });

  it("refuses a PIN in the words, an impossible day, and more than 10", async () => {
    const { call } = setup();
    expect((await call("POST", "/reminders", { request: "Send Ama 50, my PIN is 1234", schedule: friday })).status).toBe(400);
    expect((await call("POST", "/reminders", { request: "Send Ama 50", schedule: { kind: "monthly", day: 31, hour: 9, minute: 0 } })).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await call("POST", "/reminders", { request: `Send Ama ${i + 1}`, schedule: friday })).status).toBe(201);
    expect((await call("POST", "/reminders", { request: "Send Ama 99", schedule: friday })).status).toBe(409);
  });

  it("sends a due reminder once, moves it to next week, and never sends one a day late", async () => {
    const { api, call, sent, set } = setup();
    await call("POST", "/reminders", { request: "Send Ama 50 cedis", schedule: friday });
    expect(await api.tick()).toBe(0);
    set("2026-12-25T18:00:30Z");
    expect(await api.tick()).toBe(1);
    expect(sent[0]).toMatchObject({ userId: "u1", notice: { kind: "money_reminder", data: { request: "Send Ama 50 cedis" } } });
    expect(await api.tick()).toBe(0);
    expect((await call("GET", "/reminders")).body.reminders[0].next_at).toBe("2027-01-01T18:00:00.000Z");
    // The server was down for days: no late alert, just the next time.
    set("2027-01-04T09:00:00Z");
    expect(await api.tick()).toBe(0);
    expect((await call("GET", "/reminders")).body.reminders[0].next_at).toBe("2027-01-08T18:00:00.000Z");
  });
});

describe("one-off reminders (PRD §5I)", () => {
  const tuesday = new Date("2026-12-22T15:00:00Z");
  it("tomorrow, on Friday, at the end of the month, tonight", () => {
    expect(reminderIn("Remind me to pay ECG tomorrow", tuesday)).toEqual({ request: "Pay ECG", schedule: { kind: "once", day: null, on: "2026-12-23", hour: 9, minute: 0 } });
    expect(reminderIn("Remind me to buy airtime on Friday", tuesday)?.schedule).toMatchObject({ kind: "once", on: "2026-12-25" });
    expect(reminderIn("Remind me to check my spending at the end of the month", tuesday)).toMatchObject({ request: "Check my spending", schedule: { kind: "once", on: "2026-12-31" } });
    expect(reminderIn("Remind me to call mum tonight", tuesday)?.schedule).toMatchObject({ on: "2026-12-22", hour: 20 });
    expect(describeSchedule({ kind: "once", day: null, on: "2026-12-23", hour: 9, minute: 0 }, true)).toBe("on Wednesday 23 Dec at 09:00");
  });
  it("a send for tomorrow becomes a reminder, never a payment now", () => {
    expect(reminderIn("send Ama 20 cedis tomorrow", tuesday)).toMatchObject({ request: "Send Ama 20 cedis", schedule: { kind: "once", on: "2026-12-23" } });
  });
  it("'every Friday' still repeats", () => {
    expect(reminderIn("Remind me to send Ama 50 cedis every Friday", tuesday)?.schedule.kind).toBe("weekly");
  });
  it("the server sends a one-off reminder once, then removes it; a time already past is refused", async () => {
    const db = openDatabase();
    db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'Test', '2026-12-01T00:00:00Z')").run();
    let clock = tuesday;
    const sent: StoredNotification[] = [];
    const api = createRemindersApi({ db, authenticate: () => "u1", now: () => clock, notify: async (_u, n) => (sent.push(n), 1) });
    const call = async (method: string, path: string, body?: unknown) => (await api.handler({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
    expect((await call("POST", "/reminders", { request: "Pay ECG", schedule: { kind: "once", day: null, on: "2026-12-21", hour: 9, minute: 0 } })).status).toBe(400);
    expect((await call("POST", "/reminders", { request: "Pay ECG", schedule: { kind: "once", day: null, on: "2026-12-23", hour: 9, minute: 0 } })).status).toBe(201);
    clock = new Date("2026-12-23T09:00:30Z");
    expect(await api.tick()).toBe(1);
    expect(sent[0]?.data.request).toBe("Pay ECG");
    expect((await call("GET", "/reminders")).body.reminders).toEqual([]);
  });
});
