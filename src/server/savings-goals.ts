/**
 * Savings goals (in the spirit of the PRD's money habits): the person names a goal and a target,
 * optionally a date, and tells the app what they put aside. The money stays where they keep it
 * (their wallet, a bank, a susu); the app never holds funds. Every change is kept as an entry.
 *
 *   GET    /savings-goals                         the goals, with saved so far
 *   POST   /savings-goals { name, target_minor, due_on? }   new goal (same name: new target/date)
 *   POST   /savings-goals/:id/entries { amount_minor }      put aside (+) or took out (-)
 *   DELETE /savings-goals/:id
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type SavingsGoal = { id: string; name: string; target_minor: number; saved_minor: number; due_on: string | null; created_at: string };

const MAX_GOALS = 20;
const NAME = z.string().trim().min(1).max(40);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function createSavingsGoalsApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();
  const list = (userId: string) =>
    deps.db.prepare("SELECT id, name, target_minor, saved_minor, due_on, created_at FROM savings_goals WHERE user_id = ? ORDER BY created_at").all(userId) as SavingsGoal[];
  const one = (userId: string, id: string) =>
    deps.db.prepare("SELECT id, name, target_minor, saved_minor, due_on, created_at FROM savings_goals WHERE user_id = ? AND id = ?").get(userId, id) as SavingsGoal | undefined;

  router.add("GET", "/savings-goals", signed(async (_r, _p, userId) => json(200, { goals: list(userId) })));

  router.add(
    "POST",
    "/savings-goals",
    signed(async (request, _p, userId) => {
      const body = z.strictObject({ name: NAME, target_minor: z.number().int().positive().max(100_000_000), due_on: DATE.nullable().optional() }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const at = now().toISOString();
      const { name, target_minor } = body.data;
      const due_on = body.data.due_on ?? null;
      const same = deps.db.prepare("SELECT id FROM savings_goals WHERE user_id = ? AND lower(name) = lower(?)").get(userId, name) as { id: string } | undefined;
      if (same) {
        deps.db.prepare("UPDATE savings_goals SET target_minor = ?, due_on = ?, updated_at = ? WHERE id = ?").run(target_minor, due_on, at, same.id);
        return json(200, { goal: one(userId, same.id), updated: true });
      }
      if (list(userId).length >= MAX_GOALS) return problem(409, "too_many_goals", `At most ${MAX_GOALS} goals.`);
      const id = randomUUID();
      deps.db
        .prepare("INSERT INTO savings_goals (id, user_id, name, target_minor, saved_minor, due_on, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)")
        .run(id, userId, name, target_minor, due_on, at, at);
      return json(201, { goal: one(userId, id), updated: false });
    }),
  );

  router.add(
    "POST",
    "/savings-goals/:id/entries",
    signed(async (request, params, userId) => {
      const goal = one(userId, params.id!);
      if (!goal) return problem(404, "not_found", "No such goal.");
      const body = z.strictObject({ amount_minor: z.number().int().refine((n) => n !== 0).refine((n) => Math.abs(n) <= 100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const amount = body.data.amount_minor;
      // Taking out more than was put aside is refused, never shown as a negative saving.
      if (goal.saved_minor + amount < 0) return problem(409, "more_than_saved", "That's more than you've put aside for this goal.");
      const at = now().toISOString();
      deps.db.prepare("INSERT INTO savings_entries (id, goal_id, user_id, amount_minor, created_at) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), goal.id, userId, amount, at);
      deps.db.prepare("UPDATE savings_goals SET saved_minor = saved_minor + ?, updated_at = ? WHERE id = ?").run(amount, at, goal.id);
      return json(200, { goal: one(userId, goal.id) });
    }),
  );

  router.add(
    "DELETE",
    "/savings-goals/:id",
    signed(async (_r, params, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM savings_goals WHERE user_id = ? AND id = ?").run(userId, params.id!).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No such goal.");
    }),
  );
  return router.handler();
}
