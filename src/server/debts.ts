/**
 * Who owes the person money, and whom they owe: a record they keep by voice or typing ("Ama owes
 * me 50", "I owe Kofi 20"). No money moves and nobody is contacted. A payment is either told
 * ("Ama paid me 20") or read from the network's own MoMo message (src/server/wallet.ts calls
 * [settleFromWallet]): money in from Ama pays down what Ama owes, money out to Kofi pays down what
 * the person owes Kofi, each message counted once.
 *
 *   GET    /debts                                       open ones first, then the last 10 settled
 *   POST   /debts { name, direction, amount_minor }     new (same name and direction open: added to it)
 *   POST   /debts/:id/payments { amount_minor }         paid back (all of it at most)
 *   DELETE /debts/:id                                   forgotten
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type Debt = {
  id: string;
  name: string;
  direction: "owed_to_me" | "i_owe";
  amount_minor: number;
  paid_minor: number;
  created_at: string;
  settled_at: string | null;
};

const MAX_OPEN = 50;
const COLUMNS = "id, name, direction, amount_minor, paid_minor, created_at, settled_at";

function one(db: Database, userId: string, id: string): Debt | undefined {
  return db.prepare(`SELECT ${COLUMNS} FROM debts WHERE user_id = ? AND id = ?`).get(userId, id) as Debt | undefined;
}

/** Records a payment on a debt (at most what's left) and settles it when it's all paid. */
function pay(db: Database, debt: Debt, userId: string, amount: number, at: string, walletMessageId: string | null): number {
  const paid = Math.min(amount, debt.amount_minor - debt.paid_minor);
  if (paid <= 0) return 0;
  db.prepare("INSERT INTO debt_payments (id, debt_id, user_id, amount_minor, wallet_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(randomUUID(), debt.id, userId, paid, walletMessageId, at);
  const settled = debt.paid_minor + paid >= debt.amount_minor;
  db.prepare("UPDATE debts SET paid_minor = paid_minor + ?, updated_at = ?, settled_at = ? WHERE id = ?").run(paid, at, settled ? at : null, debt.id);
  return paid;
}

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);

/** True when every word of the debt's name is in the message's name ("Ama" ↔ "AMA MENSAH"). */
export function sameName(debtName: string, counterparty: string): boolean {
  const theirs = new Set(words(counterparty));
  const ours = words(debtName);
  return ours.length > 0 && ours.every((w) => theirs.has(w));
}

/**
 * A MoMo message just kept: money in from someone who owes the person (or money out to someone
 * they owe) pays that debt down. Only when exactly one open debt matches the name, and only for
 * messages after the debt was written down, so a guess never settles the wrong one.
 */
export function settleFromWallet(
  db: Database,
  userId: string,
  row: { id: string; direction: "in" | "out"; kind: string; amount_minor: number; counterparty: string | null; message_at: string },
  at: Date,
): void {
  if (!row.counterparty) return;
  const direction = row.direction === "in" && row.kind === "received" ? "owed_to_me" : row.direction === "out" && (row.kind === "sent" || row.kind === "payment") ? "i_owe" : null;
  if (!direction) return;
  const open = (db.prepare(`SELECT ${COLUMNS} FROM debts WHERE user_id = ? AND direction = ? AND settled_at IS NULL AND created_at <= ?`).all(userId, direction, row.message_at) as Debt[]).filter((d) =>
    sameName(d.name, row.counterparty!),
  );
  if (open.length !== 1) return;
  pay(db, open[0]!, userId, row.amount_minor, at.toISOString(), row.id);
}

export function createDebtsApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();
  const list = (userId: string) => {
    const open = deps.db.prepare(`SELECT ${COLUMNS} FROM debts WHERE user_id = ? AND settled_at IS NULL ORDER BY created_at`).all(userId) as Debt[];
    const settled = deps.db.prepare(`SELECT ${COLUMNS} FROM debts WHERE user_id = ? AND settled_at IS NOT NULL ORDER BY settled_at DESC LIMIT 10`).all(userId) as Debt[];
    return { open, settled };
  };

  router.add("GET", "/debts", signed(async (_r, _p, userId) => json(200, list(userId))));

  router.add(
    "POST",
    "/debts",
    signed(async (request, _p, userId) => {
      const body = z
        .strictObject({ name: z.string().trim().min(1).max(40), direction: z.enum(["owed_to_me", "i_owe"]), amount_minor: z.number().int().positive().max(100_000_000) })
        .safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const { name, direction, amount_minor } = body.data;
      const at = now().toISOString();
      const same = deps.db.prepare("SELECT id, amount_minor FROM debts WHERE user_id = ? AND direction = ? AND settled_at IS NULL AND lower(name) = lower(?)").get(userId, direction, name) as
        | { id: string; amount_minor: number }
        | undefined;
      if (same) {
        if (same.amount_minor + amount_minor > 100_000_000) return problem(409, "too_large", "That's more than the app can keep for one person.");
        deps.db.prepare("UPDATE debts SET amount_minor = amount_minor + ?, updated_at = ? WHERE id = ?").run(amount_minor, at, same.id);
        return json(200, { debt: one(deps.db, userId, same.id), added: true });
      }
      if (list(userId).open.length >= MAX_OPEN) return problem(409, "too_many", `At most ${MAX_OPEN} open at a time.`);
      const id = randomUUID();
      deps.db.prepare("INSERT INTO debts (id, user_id, name, direction, amount_minor, paid_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)").run(id, userId, name, direction, amount_minor, at, at);
      return json(201, { debt: one(deps.db, userId, id), added: false });
    }),
  );

  router.add(
    "POST",
    "/debts/:id/payments",
    signed(async (request, params, userId) => {
      const debt = one(deps.db, userId, params.id!);
      if (!debt) return problem(404, "not_found", "No such record.");
      if (debt.settled_at) return problem(409, "settled", "That's already paid in full.");
      const body = z.strictObject({ amount_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const paid = pay(deps.db, debt, userId, body.data.amount_minor, now().toISOString(), null);
      return json(200, { debt: one(deps.db, userId, debt.id), paid_minor: paid });
    }),
  );

  router.add(
    "DELETE",
    "/debts/:id",
    signed(async (_r, params, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM debts WHERE user_id = ? AND id = ?").run(userId, params.id!).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No such record.");
    }),
  );
  return router.handler();
}
