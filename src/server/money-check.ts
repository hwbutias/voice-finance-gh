/**
 * "Did Kofi send me 200?": answered only from the networks' own MoMo messages the person linked
 * (wallet_messages: read from MoMo senders on their phone, or pasted by them). Fake "I sent you
 * money by mistake" texts from ordinary numbers are never read, so they can't make a yes.
 *
 *   GET /wallet-check?name=Kofi&amount_minor=20000   money in over the last 60 days that matches
 */
import type { Database } from "../db/index.js";
import { sameName } from "./debts.js";
import { badRequest, json, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type ReceivedMatch = { network: "mtn" | "telecel" | "at" | null; amount_minor: number; counterparty: string | null; txn_id: string | null; message_at: string; source: "phone" | "pasted" };

export function createMoneyCheckApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();
  router.add(
    "GET",
    "/wallet-check",
    signed(async (request, _p, userId) => {
      const name = typeof request.query.name === "string" ? request.query.name.trim() : "";
      const rawAmount = typeof request.query.amount_minor === "string" ? request.query.amount_minor : "";
      const amount = rawAmount ? Number(rawAmount) : null;
      if (name.length > 40 || (amount !== null && (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000))) return badRequest([{ message: "name up to 40 letters; amount_minor a positive whole number", path: ["query"] }]);
      const linked = (deps.db.prepare("SELECT count(*) AS n FROM wallet_messages WHERE user_id = ?").get(userId) as { n: number }).n > 0;
      const since = new Date(now().getTime() - 60 * 86_400_000).toISOString();
      const rows = deps.db
        .prepare("SELECT network, amount_minor, counterparty, txn_id, message_at, source FROM wallet_messages WHERE user_id = ? AND direction = 'in' AND message_at >= ? ORDER BY message_at DESC LIMIT 500")
        .all(userId, since) as ReceivedMatch[];
      const matches = rows.filter((r) => (amount === null || r.amount_minor === amount) && (!name || (r.counterparty !== null && sameName(name, r.counterparty)))).slice(0, 5);
      return json(200, { linked, matches });
    }),
  );
  return router.handler();
}
