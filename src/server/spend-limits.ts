/**
 * Spending limits (PRD balance protection, without a partner to read balances): the person sets a
 * most-per-day, -week or -month; every payment is checked before it is confirmed, against what
 * they already spent through their own menus (menu_activity: went through, or started and not
 * yet said to have failed). Ghana time is UTC; a week starts on Monday.
 *
 *   GET    /spend-limits                         the limits, with what's spent in each period
 *   PUT    /spend-limits/:period { max_minor }   set one (day | week | month)
 *   DELETE /spend-limits/:period
 *   GET    /spend-limits/check?amount_minor=…    would this payment go over? { over: null | {...} }
 */
import { z } from "zod";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type LimitPeriod = "day" | "week" | "month";
const PERIODS: readonly LimitPeriod[] = ["day", "week", "month"];

/** When the period that holds `now` started (UTC). */
export function periodStart(period: LimitPeriod, now: Date): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  if (period === "day") return new Date(Date.UTC(y, m, d));
  if (period === "month") return new Date(Date.UTC(y, m, 1));
  const sinceMonday = (now.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(y, m, d - sinceMonday));
}

/** Money out through the person's menus since the period began (failed ones and deposits don't count). */
export function spentSince(db: Database, userId: string, since: Date): number {
  const row = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS n FROM menu_activity WHERE user_id = ? AND created_at >= ? AND amount_minor IS NOT NULL AND status IN ('successful', 'started', 'unknown') AND kind NOT IN ('cash_in', 'loan')")
    .get(userId, since.toISOString()) as { n: number };
  // Money out the network's own messages show (wallet linked), unless it's a menu payment already counted.
  const wallet = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS n FROM wallet_messages WHERE user_id = ? AND direction = 'out' AND message_at >= ? AND id NOT IN (SELECT wallet_message_id FROM wallet_matches WHERE user_id = ?)")
    .get(userId, since.toISOString(), userId) as { n: number };
  return row.n + wallet.n;
}

export type LimitCheck = { period: LimitPeriod; max_minor: number; spent_minor: number } | null;

export function checkLimits(db: Database, userId: string, amount: number, now: Date): LimitCheck {
  const limits = db.prepare("SELECT period, max_minor FROM spend_limits WHERE user_id = ?").all(userId) as Array<{ period: LimitPeriod; max_minor: number }>;
  for (const period of PERIODS) {
    const limit = limits.find((l) => l.period === period);
    if (!limit) continue;
    const spent = spentSince(db, userId, periodStart(period, now));
    if (spent + amount > limit.max_minor) return { period, max_minor: limit.max_minor, spent_minor: spent };
  }
  return null;
}

export function createSpendLimitsApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();
  const isPeriod = (p: string | undefined): p is LimitPeriod => PERIODS.includes(p as LimitPeriod);

  router.add(
    "GET",
    "/spend-limits",
    signed(async (_r, _p, userId) => {
      const rows = deps.db.prepare("SELECT period, max_minor FROM spend_limits WHERE user_id = ?").all(userId) as Array<{ period: LimitPeriod; max_minor: number }>;
      const at = now();
      return json(200, { limits: PERIODS.flatMap((p) => rows.filter((r) => r.period === p).map((r) => ({ ...r, spent_minor: spentSince(deps.db, userId, periodStart(p, at)) }))) });
    }),
  );
  router.add(
    "GET",
    "/spend-limits/check",
    signed(async (request, _p, userId) => {
      const amount = Number(request.query.amount_minor);
      if (!Number.isInteger(amount) || amount <= 0) return problem(400, "bad_amount", "amount_minor must be a positive whole number of pesewas.");
      return json(200, { over: checkLimits(deps.db, userId, amount, now()) });
    }),
  );
  router.add(
    "PUT",
    "/spend-limits/:period",
    signed(async (request, params, userId) => {
      if (!isPeriod(params.period)) return problem(404, "not_found", "Use day, week or month.");
      const body = z.strictObject({ max_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      deps.db
        .prepare("INSERT INTO spend_limits (user_id, period, max_minor, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, period) DO UPDATE SET max_minor = excluded.max_minor, updated_at = excluded.updated_at")
        .run(userId, params.period, body.data.max_minor, now().toISOString());
      return json(200, { period: params.period, max_minor: body.data.max_minor });
    }),
  );
  router.add(
    "DELETE",
    "/spend-limits/:period",
    signed(async (_r, params, userId) => {
      if (!isPeriod(params.period)) return problem(404, "not_found", "Use day, week or month.");
      const removed = Number(deps.db.prepare("DELETE FROM spend_limits WHERE user_id = ? AND period = ?").run(userId, params.period).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No such limit.");
    }),
  );
  return router.handler();
}
