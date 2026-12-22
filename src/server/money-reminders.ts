/**
 * Money reminders (src/money-reminders.ts): the real-mode stand-in for automatic rules.
 *
 *   GET    /reminders        the user's reminders
 *   POST   /reminders        { request, schedule: { kind, day, hour, minute }, language }
 *   DELETE /reminders/:id
 *
 * tick() (every minute, and once at start-up) sends each due reminder as a push alert to the
 * user's phones; tapping it opens the chat with the request typed in. A reminder missed by more
 * than a day (the server was down) is not sent late: it moves on to its next time. A reminder
 * never sends money and never holds a PIN, code or account secret.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_REMINDERS, MAX_REQUEST_LENGTH, checkSchedule, nextAt, type ReminderSchedule } from "../money-reminders.js";
import type { StoredNotification } from "../notifications.js";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

const SECRET = /\b(pin|password|passcode|otp|one[- ]time|verification code|secret)\b/i;
const LATE = 24 * 60 * 60 * 1000;

type Row = { id: string; user_id: string; request: string; kind: ReminderSchedule["kind"]; day: number | null; on_date: string | null; hour: number; minute: number; language: "en" | "tw"; next_at: string; last_sent_at: string | null; created_at: string };

const view = (r: Row) => ({ id: r.id, request: r.request, schedule: scheduleOf(r), language: r.language, next_at: r.next_at, last_sent_at: r.last_sent_at });
function scheduleOf(r: Row): ReminderSchedule {
  return { kind: r.kind, day: r.day, hour: r.hour, minute: r.minute, ...(r.kind === "once" ? { on: r.on_date } : {}) };
}

const Body = z.strictObject({
  request: z.string().trim().min(4).max(MAX_REQUEST_LENGTH),
  schedule: z.strictObject({ kind: z.enum(["daily", "weekly", "monthly", "once"]), day: z.number().int().nullable(), hour: z.number().int(), minute: z.number().int(), on: z.string().max(10).nullable().optional() }),
  language: z.enum(["en", "tw"]).default("en"),
});

export type RemindersDeps = {
  db: Database;
  authenticate: Authenticate;
  now?: () => Date;
  /** Sends a notice to the user's phones (push.ts); returns how many phones accepted it. */
  notify: (userId: string, notice: StoredNotification) => Promise<number>;
};

export function createRemindersApi(deps: RemindersDeps): { handler: Handler; tick: () => Promise<number> } {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add(
    "GET",
    "/reminders",
    signed(async (_r, _p, userId) => {
      const rows = deps.db.prepare("SELECT * FROM money_reminders WHERE user_id = ? ORDER BY created_at").all(userId) as Row[];
      return json(200, { reminders: rows.map(view) });
    }),
  );

  router.add(
    "POST",
    "/reminders",
    signed(async (request, _p, userId) => {
      const body = Body.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const { request: words, schedule, language } = body.data;
      if (!checkSchedule(schedule)) return problem(400, "bad_schedule", "That time doesn't work: choose a day of the month from 1 to 28, a weekday, or every day.");
      if (SECRET.test(words)) return problem(400, "secret_in_request", "A reminder can't hold a PIN or code.");
      const count = (deps.db.prepare("SELECT COUNT(*) AS n FROM money_reminders WHERE user_id = ?").get(userId) as { n: number }).n;
      if (count >= MAX_REMINDERS) return problem(409, "too_many_reminders", `You can have up to ${MAX_REMINDERS} reminders. Stop one first.`);
      const id = `rem_${randomUUID()}`;
      const at = now();
      // A one-off reminder for a time already gone is refused, not sent at once.
      if (schedule.kind === "once" && nextAt(schedule, at).getTime() < at.getTime() - 60_000) return problem(400, "reminder_in_past", "That time has already passed. Choose a later one.");
      deps.db
        .prepare("INSERT INTO money_reminders (id, user_id, request, kind, day, on_date, hour, minute, language, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, userId, words, schedule.kind, schedule.day, schedule.kind === "once" ? (schedule.on ?? null) : null, schedule.hour, schedule.minute, language, nextAt(schedule, at).toISOString(), at.toISOString());
      const row = deps.db.prepare("SELECT * FROM money_reminders WHERE id = ?").get(id) as Row;
      const phones = (deps.db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?").get(userId) as { n: number }).n;
      return json(201, { reminder: view(row), alerts_on: phones > 0 });
    }),
  );

  router.add(
    "DELETE",
    "/reminders/:id",
    signed(async (_r, params, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM money_reminders WHERE id = ? AND user_id = ?").run(params.id ?? "", userId).changes);
      return removed ? json(200, { deleted: true }) : problem(404, "not_found", "No such reminder.");
    }),
  );

  /** Send every due reminder once, and move each to its next time. Returns how many were sent. */
  const tick = async (): Promise<number> => {
    const at = now();
    const due = deps.db.prepare("SELECT * FROM money_reminders WHERE next_at <= ?").all(at.toISOString()) as Row[];
    let sent = 0;
    for (const r of due) {
      const late = at.getTime() - Date.parse(r.next_at) > LATE;
      // Move on first, so a crash while sending never repeats it. A one-off reminder is removed.
      if (r.kind === "once") deps.db.prepare("DELETE FROM money_reminders WHERE id = ?").run(r.id);
      else deps.db.prepare("UPDATE money_reminders SET next_at = ?, last_sent_at = CASE WHEN ? THEN last_sent_at ELSE ? END WHERE id = ?").run(nextAt(scheduleOf(r), at).toISOString(), late ? 1 : 0, at.toISOString(), r.id);
      if (late) continue;
      const notice: StoredNotification = { id: `${r.id}:${r.next_at}`, kind: "money_reminder", data: { reminder_id: r.id, request: r.request }, createdAt: at.toISOString(), readAt: null };
      try {
        sent += (await deps.notify(r.user_id, notice)) > 0 ? 1 : 0;
      } catch {
        // The push service is unreachable: the next time still comes.
      }
    }
    return sent;
  };

  return { handler: router.handler(), tick };
}
