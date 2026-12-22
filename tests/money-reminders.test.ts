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
