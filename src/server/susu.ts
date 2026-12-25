/**
 * Susu: group (or collector) contributions the person keeps count of. "I pay 50 into my susu
 * every week", "I paid my susu", "I got my susu money, 1000". The money is with the group or
 * collector; the app only counts. A MoMo payment to the collector (or one whose reference says
 * susu) is counted by itself from the network's message, once, when exactly one susu matches.
 *
 *   GET    /susu                                  each susu with what was paid in and when it's next due
 *   POST   /susu { name, amount_minor, frequency, collector?, payout_on? }   new (same name: changed)
 *   POST   /susu/:id/contributions { amount_minor }   paid in
 *   POST   /susu/:id/payout { amount_minor }           the person's turn: received the payout
 *   DELETE /susu/:id
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { sameName } from "./debts.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type Susu = {
  id: string;
  name: string;
  amount_minor: number;
  frequency: "daily" | "weekly" | "monthly";
  collector: string | null;
  payout_on: string | null;
  paid_out_minor: number | null;
  paid_out_at: string | null;
  created_at: string;
  paid_in_minor: number;
  contributions: number;
  last_paid_at: string | null;
};

const MAX = 10;

function list(db: Database, userId: string): Susu[] {
  return db
    .prepare(
      `SELECT g.id, g.name, g.amount_minor, g.frequency, g.collector, g.payout_on, g.paid_out_minor, g.paid_out_at, g.created_at,
              COALESCE(SUM(c.amount_minor), 0) AS paid_in_minor, COUNT(c.id) AS contributions, MAX(c.created_at) AS last_paid_at
         FROM susu_groups g LEFT JOIN susu_contributions c ON c.group_id = g.id
        WHERE g.user_id = ? GROUP BY g.id ORDER BY g.created_at`,
    )
    .all(userId) as Susu[];
}

/**
 * A MoMo payment just kept: to the susu's collector, or with "susu" in its reference, counts as a
 * contribution. Only money out, only when exactly one susu matches, each message once.
 */
export function susuFromWallet(db: Database, userId: string, row: { id: string; direction: "in" | "out"; amount_minor: number; counterparty: string | null; reference: string | null; message_at: string }, at: Date): void {
  if (row.direction !== "out") return;
  const groups = db.prepare("SELECT id, name, collector, created_at FROM susu_groups WHERE user_id = ? AND created_at <= ?").all(userId, row.message_at) as Array<{ id: string; name: string; collector: string | null; created_at: string }>;
  const byCollector = groups.filter((g) => g.collector && row.counterparty && sameName(g.collector, row.counterparty));
  const saysSusu = /\bsusu\b/i.test(row.reference ?? "");
  const match = byCollector.length === 1 ? byCollector : byCollector.length === 0 && saysSusu && groups.length === 1 ? groups : [];
  if (match.length !== 1) return;
  db.prepare("INSERT OR IGNORE INTO susu_contributions (id, group_id, user_id, amount_minor, wallet_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(randomUUID(), match[0]!.id, userId, row.amount_minor, row.id, at.toISOString());
}

export function createSusuApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();
  const one = (userId: string, id: string) => list(deps.db, userId).find((g) => g.id === id);

  router.add("GET", "/susu", signed(async (_r, _p, userId) => json(200, { susu: list(deps.db, userId) })));

  router.add(
    "POST",
    "/susu",
    signed(async (request, _p, userId) => {
      const body = z
        .strictObject({
          name: z.string().trim().min(1).max(40),
          amount_minor: z.number().int().positive().max(100_000_000),
          frequency: z.enum(["daily", "weekly", "monthly"]),
          collector: z.string().trim().min(1).max(40).nullable().optional(),
          payout_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        })
        .safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const { name, amount_minor, frequency } = body.data;
      const at = now().toISOString();
      const same = deps.db.prepare("SELECT id, collector, payout_on FROM susu_groups WHERE user_id = ? AND lower(name) = lower(?)").get(userId, name) as { id: string; collector: string | null; payout_on: string | null } | undefined;
      if (same) {
        deps.db
          .prepare("UPDATE susu_groups SET amount_minor = ?, frequency = ?, collector = ?, payout_on = ?, updated_at = ? WHERE id = ?")
          .run(amount_minor, frequency, body.data.collector ?? same.collector, body.data.payout_on ?? same.payout_on, at, same.id);
        return json(200, { susu: one(userId, same.id), updated: true });
      }
      if (list(deps.db, userId).length >= MAX) return problem(409, "too_many", `At most ${MAX}.`);
      const id = randomUUID();
      deps.db
        .prepare("INSERT INTO susu_groups (id, user_id, name, amount_minor, frequency, collector, payout_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, userId, name, amount_minor, frequency, body.data.collector ?? null, body.data.payout_on ?? null, at, at);
      return json(201, { susu: one(userId, id), updated: false });
    }),
  );

  router.add(
    "POST",
    "/susu/:id/contributions",
    signed(async (request, params, userId) => {
      if (!one(userId, params.id!)) return problem(404, "not_found", "No such susu.");
      const body = z.strictObject({ amount_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      deps.db.prepare("INSERT INTO susu_contributions (id, group_id, user_id, amount_minor, created_at) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), params.id!, userId, body.data.amount_minor, now().toISOString());
      return json(200, { susu: one(userId, params.id!) });
    }),
  );

  router.add(
    "POST",
    "/susu/:id/payout",
    signed(async (request, params, userId) => {
      if (!one(userId, params.id!)) return problem(404, "not_found", "No such susu.");
      const body = z.strictObject({ amount_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const at = now().toISOString();
      deps.db.prepare("UPDATE susu_groups SET paid_out_minor = ?, paid_out_at = ?, updated_at = ? WHERE id = ?").run(body.data.amount_minor, at, at, params.id!);
      return json(200, { susu: one(userId, params.id!) });
    }),
  );

  router.add(
    "DELETE",
    "/susu/:id",
    signed(async (_r, params, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM susu_groups WHERE user_id = ? AND id = ?").run(userId, params.id!).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No such susu.");
    }),
  );
  return router.handler();
}
