/**
 * The person's MoMo wallet, linked for free from the networks' own transaction messages
 * (src/momo-sms.ts): read on their phone with consent (Android app) or pasted by them.
 *
 *   POST   /wallet/messages { messages: [{ body, sender?, at?, source }] }   read and keep the facts
 *   GET    /wallet                                    balance per network (as of its last message), recent
 *   DELETE /wallet                                    unlink: everything read is deleted
 *
 * The text is read here again (the phone's reading is never trusted) and never stored. A PIN or
 * code message is refused. The balance is only ever the network's own figure, with its time.
 */
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { isSecretMessage, parseMomoSms } from "../momo-sms.js";
import { settleFromWallet } from "./debts.js";
import { susuFromWallet } from "./susu.js";
import type { StoredNotification } from "../notifications.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type WalletRow = {
  id: string;
  network: "mtn" | "telecel" | "at" | null;
  direction: "in" | "out";
  kind: string;
  amount_minor: number;
  fee_minor: number | null;
  balance_minor: number | null;
  counterparty: string | null;
  txn_id: string | null;
  reference: string | null;
  source: "phone" | "pasted";
  message_at: string;
};

const Body = z.strictObject({
  messages: z
    .array(z.strictObject({ body: z.string().min(1).max(2000), sender: z.string().max(40).nullable().optional(), at: z.string().datetime().nullable().optional(), source: z.enum(["phone", "pasted"]), network: z.enum(["mtn", "telecel", "at"]).nullable().optional() }))
    .min(1)
    .max(200),
});

export function walletRows(db: Database, userId: string): WalletRow[] {
  return db
    .prepare("SELECT id, network, direction, kind, amount_minor, fee_minor, balance_minor, counterparty, txn_id, reference, source, message_at FROM wallet_messages WHERE user_id = ? ORDER BY message_at DESC")
    .all(userId) as WalletRow[];
}

/**
 * A payment started in the app through the person's menu, still waiting to be confirmed, that
 * this message is about (same amount, money out, sent up to 30 minutes before the message):
 * marked as gone through, by the network's own message, and counted once (wallet_matches).
 */
function confirmMenuPayment(db: Database, userId: string, row: WalletRow, at: Date): void {
  const since = new Date(Date.parse(row.message_at) - 30 * 60_000).toISOString();
  const menu = db
    .prepare("SELECT id FROM menu_activity WHERE user_id = ? AND amount_minor = ? AND kind IN ('send', 'bill', 'airtime', 'data', 'bank_send', 'cash_out') AND status IN ('started', 'unknown') AND created_at BETWEEN ? AND ? AND id NOT IN (SELECT menu_activity_id FROM wallet_matches) ORDER BY created_at DESC LIMIT 1")
    .get(userId, row.amount_minor, since, row.message_at) as { id: string } | undefined;
  if (!menu) return;
  db.prepare("UPDATE menu_activity SET status = 'successful', status_by = 'network', updated_at = ? WHERE id = ?").run(at.toISOString(), menu.id);
  db.prepare("INSERT OR IGNORE INTO wallet_matches (menu_activity_id, wallet_message_id, user_id) VALUES (?, ?, ?)").run(menu.id, row.id, userId);
}

const NET_NAME: Record<string, string> = { mtn: "MTN MoMo", telecel: "Telecel Cash", at: "AT Money" };

/**
 * After new messages: if the newest balance went below the person's alert, notify once (until
 * it's back above). Only the network's own balance figure is used.
 */
async function checkBalanceAlert(db: Database, userId: string, at: Date, notify?: (userId: string, n: StoredNotification) => Promise<number>): Promise<void> {
  const alert = db.prepare("SELECT min_minor, below FROM balance_alerts WHERE user_id = ?").get(userId) as { min_minor: number; below: number } | undefined;
  if (!alert) return;
  const last = db.prepare("SELECT network, balance_minor, message_at FROM wallet_messages WHERE user_id = ? AND balance_minor IS NOT NULL ORDER BY message_at DESC LIMIT 1").get(userId) as { network: string | null; balance_minor: number; message_at: string } | undefined;
  if (!last) return;
  const below = last.balance_minor < alert.min_minor;
  if (below === (alert.below === 1)) return;
  db.prepare("UPDATE balance_alerts SET below = ?, updated_at = ? WHERE user_id = ?").run(below ? 1 : 0, at.toISOString(), userId);
  if (!below || !notify) return;
  const notice: StoredNotification = { id: `low:${userId}:${last.message_at}`, kind: "low_balance", data: { amount_minor: last.balance_minor, min_minor: alert.min_minor, account_name: NET_NAME[last.network ?? "mtn"] ?? "MoMo" }, createdAt: at.toISOString(), readAt: null };
  await notify(userId, notice).catch(() => 0);
}

export function createWalletApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date; notify?: (userId: string, n: StoredNotification) => Promise<number> }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add(
    "POST",
    "/wallet/messages",
    signed(async (request, _p, userId) => {
      const body = Body.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      let added = 0;
      let duplicate = 0;
      let ignored = 0;
      const at = now();
      const kept: WalletRow[] = [];
      for (const m of body.data.messages) {
        if (isSecretMessage(m.body)) {
          ignored++;
          continue;
        }
        const read = parseMomoSms(m.body, m.sender ?? null);
        if (!read) {
          ignored++;
          continue;
        }
        const hash = createHash("sha256").update(`${userId}\n${m.body.replace(/\s+/g, " ").trim()}`).digest("hex");
        // A message from the future is taken as now; the phone's clock can be wrong.
        const when = m.at && Date.parse(m.at) <= at.getTime() ? new Date(m.at).toISOString() : at.toISOString();
        const sameTxn = read.txnId
          ? deps.db.prepare("SELECT 1 FROM wallet_messages WHERE user_id = ? AND txn_id = ? AND direction = ?").get(userId, read.txnId, read.direction)
          : undefined;
        if (sameTxn) {
          duplicate++;
          continue;
        }
        const row: WalletRow = {
          id: randomUUID(),
          // The network the message names; else the one the person chose in the app (pasted text often omits it).
          network: read.network ?? m.network ?? null,
          direction: read.direction,
          kind: read.kind,
          amount_minor: read.amountMinor,
          fee_minor: read.feeMinor,
          balance_minor: read.balanceMinor,
          counterparty: read.counterparty,
          txn_id: read.txnId?.slice(0, 40) ?? null,
          reference: read.reference?.slice(0, 40) ?? null,
          source: m.source,
          message_at: when,
        };
        const changes = Number(
          deps.db
            .prepare("INSERT OR IGNORE INTO wallet_messages (id, user_id, network, direction, kind, amount_minor, fee_minor, balance_minor, counterparty, txn_id, reference, source, body_hash, message_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .run(row.id, userId, row.network, row.direction, row.kind, row.amount_minor, row.fee_minor, row.balance_minor, row.counterparty, row.txn_id, row.reference, row.source, hash, row.message_at, at.toISOString()).changes,
        );
        if (changes) {
          added++;
          kept.push(row);
          if (row.direction === "out") confirmMenuPayment(deps.db, userId, row, at);
          settleFromWallet(deps.db, userId, row, at);
          susuFromWallet(deps.db, userId, row, at);
        } else duplicate++;
      }
      if (added) await checkBalanceAlert(deps.db, userId, at, deps.notify);
      return json(200, { added, duplicate, ignored, messages: kept });
    }),
  );

  router.add(
    "GET",
    "/wallet",
    signed(async (_r, _p, userId) => {
      const rows = walletRows(deps.db, userId);
      const networks = (["mtn", "telecel", "at"] as const).flatMap((network) => {
        const mine = rows.filter((r) => (r.network ?? "mtn") === network);
        const last = mine.find((r) => r.balance_minor !== null);
        return mine.length ? [{ network, balance_minor: last?.balance_minor ?? null, as_of: last?.message_at ?? null, count: mine.length }] : [];
      });
      return json(200, { linked: rows.length > 0, networks, recent: rows.slice(0, 100) });
    }),
  );

  // The low-balance alert: GET / PUT { min_minor } / DELETE.
  router.add(
    "GET",
    "/wallet/alert",
    signed(async (_r, _p, userId) => json(200, { alert: deps.db.prepare("SELECT min_minor FROM balance_alerts WHERE user_id = ?").get(userId) ?? null })),
  );
  router.add(
    "PUT",
    "/wallet/alert",
    signed(async (request, _p, userId) => {
      const body = z.strictObject({ min_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const at = now();
      deps.db
        .prepare("INSERT INTO balance_alerts (user_id, min_minor, below, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT (user_id) DO UPDATE SET min_minor = excluded.min_minor, below = 0, updated_at = excluded.updated_at")
        .run(userId, body.data.min_minor, at.toISOString());
      // Already below it now: said straight away, and notified.
      await checkBalanceAlert(deps.db, userId, at, deps.notify);
      const linked = deps.db.prepare("SELECT 1 FROM wallet_messages WHERE user_id = ? LIMIT 1").get(userId) !== undefined;
      return json(200, { min_minor: body.data.min_minor, linked });
    }),
  );
  router.add(
    "DELETE",
    "/wallet/alert",
    signed(async (_r, _p, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM balance_alerts WHERE user_id = ?").run(userId).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No balance alert.");
    }),
  );

  router.add(
    "DELETE",
    "/wallet",
    signed(async (_r, _p, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM wallet_messages WHERE user_id = ?").run(userId).changes);
      return json(200, { removed });
    }),
  );
  return router.handler();
}
