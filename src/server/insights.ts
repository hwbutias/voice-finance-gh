/**
 * Insights endpoints (INS-001), part 1:
 *
 *   GET /insights/summary?period=week|month|last_month
 *       money in and out, fees, spending by category compared with the period
 *       before, who you paid most, recurring payments, what looks unusual for
 *       you, and what the numbers may be missing
 *   GET /insights/movements?period=…
 *       the payments behind it, each with its category, so the user can check them
 *   PUT /insights/movements/:id/category   { category } or { category: null } to undo
 *
 * Worked out from recorded data only: payments made in the app (transactions)
 * and statement lines (money received, DEMO history). Nothing is sent anywhere,
 * and no AI service is used.
 */

import { z } from "zod";
import { parseBankRecipient, findBank } from "../banks.js";
import { findBiller, parseBillRecipient } from "../billers.js";
import { findAgent, parseCashRecipient } from "../cash.js";
import { dayOf } from "../business.js";
import { reportRange } from "../business-reports.js";
import { categoryOf, checkCorrection, INSIGHT_PERIODS, insightSummary, OUT_CATEGORIES, ruleCategory, type InsightSummary, type Movement, type Totals } from "../insights.js";
import type { TransactionStatus } from "../lifecycle.js";
import { pesewas } from "../money.js";
import { AccountRepository, InsightsRepository, TransactionRepository, type Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type InsightsDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

const DONE: readonly TransactionStatus[] = ["successful"];
const ENDED: readonly TransactionStatus[] = ["failed", "reversed", "cancelled"];
const UNDER_WAY: readonly TransactionStatus[] = ["submitted", "processing", "pending", "unknown", "disputed"];

/**
 * Payments made in the person's own network or bank menu (menu_activity, ID prefixed "menu-"), as
 * movements, so "How much did I spend this week?" counts them. Only ones with an amount; started
 * ones count as pending until the network or the person says how they ended.
 */
export function menuMovements(db: Database, userId: string): Movement[] {
  const rows = db
    .prepare("SELECT id, kind, provider, amount_minor, counterparty, reference, status, created_at FROM menu_activity WHERE user_id = ? AND amount_minor IS NOT NULL AND id NOT IN (SELECT menu_activity_id FROM wallet_matches WHERE user_id = ?) ORDER BY created_at")
    .all(userId, userId) as Array<{ id: string; kind: string; provider: string; amount_minor: number; counterparty: string | null; reference: string | null; status: string; created_at: string }>;
  const KIND: Record<string, Movement["kind"] | undefined> = { send: "send", bill: "bill", bank_send: "bank_transfer", data: "airtime_data", airtime: "airtime_data", cash_out: "cash_out", cash_in: "cash_in" };
  return rows.flatMap((r): Movement[] => {
    const kind = KIND[r.kind];
    if (!kind) return []; // loans: money borrowed isn't spending
    const bill = r.kind === "bill" ? (/\becg\b|light|electric/i.test(r.counterparty ?? "") ? "electricity" : /water|gwcl/i.test(r.counterparty ?? "") ? "water" : /dstv|gotv|startimes|\btv\b/i.test(r.counterparty ?? "") ? "tv" : /internet|wifi|broadband/i.test(r.counterparty ?? "") ? "internet" : null) : r.kind === "data" ? "data" : null;
    return [
      {
        id: `menu-${r.id}`,
        at: r.created_at,
        direction: r.kind === "cash_in" ? "in" : "out",
        amount: pesewas(r.amount_minor),
        fee: pesewas(0),
        accountId: `menu-${r.provider.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        accountName: r.provider,
        counterparty: r.counterparty,
        kind,
        billCategory: bill,
        status: r.status === "successful" ? "done" : r.status === "failed" ? "failed" : "pending",
        // A send's own reference says what it was for ("Food", "Rent", "School fees").
        suggested: r.kind === "send" ? referenceCategory(r.reference) : null,
        demo: false,
      },
    ];
  });
}

/**
 * The person's own MoMo messages (wallet linked for free, src/server/wallet.ts): the network's
 * record of each payment. A menu payment the network's message confirmed is counted once, here.
 */
export function walletMovements(db: Database, userId: string): Movement[] {
  const rows = db
    .prepare("SELECT id, network, direction, kind, amount_minor, fee_minor, counterparty, reference, message_at FROM wallet_messages WHERE user_id = ? ORDER BY message_at")
    .all(userId) as Array<{ id: string; network: string | null; direction: "in" | "out"; kind: string; amount_minor: number; fee_minor: number | null; counterparty: string | null; reference: string | null; message_at: string }>;
  const NAME: Record<string, string> = { mtn: "MTN MoMo", telecel: "Telecel Cash", at: "AT Money" };
  // Payments counted as a susu contribution are saving, not spending.
  const susu = new Set((db.prepare("SELECT wallet_message_id AS id FROM susu_contributions WHERE user_id = ? AND wallet_message_id IS NOT NULL").all(userId) as Array<{ id: string }>).map((r) => r.id));
  return rows.map((r) => ({
    id: `wallet-${r.id}`,
    at: r.message_at,
    direction: r.direction,
    amount: pesewas(r.amount_minor),
    fee: pesewas(r.fee_minor ?? 0),
    accountId: `wallet-${r.network ?? "mtn"}`,
    accountName: NAME[r.network ?? "mtn"]!,
    counterparty: r.counterparty,
    kind: r.kind === "received" ? "received" : r.kind === "cash_in" ? "cash_in" : r.kind === "cash_out" ? "cash_out" : r.kind === "airtime" ? "airtime_data" : r.kind === "bill" ? "bill" : "send",
    billCategory: null,
    status: "done",
    suggested: r.direction === "out" ? (susu.has(r.id) ? "savings" : (referenceCategory(r.reference) ?? payeeCategory(r.counterparty))) : null,
    demo: false,
  }));
}

/**
 * What a payee's name says the payment was for (well-known Ghanaian billers, shops, rides and
 * services), or null. Only clear names: a person's name stays "people".
 */
export function payeeCategory(name: string | null): Movement["suggested"] {
  const n = ` ${(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  if (n.trim() === "") return null;
  if (/ (?:ecg|electricity company|nedco|gwcl|ghana water|water company|dstv|gotv|multichoice|startimes|surfline|vodafone broadband|telecel broadband|busy internet|mtn fibre|canal) /.test(n)) return "utilities";
  if (/ (?:bolt|uber|yango|indrive|stc|vip jeoun|vip bus|okada|goil|shell|total ?energies|star oil|puma energy|frimps|zen petroleum|allied oil) /.test(n)) return "transport";
  if (/ (?:shoprite|melcom|max mart|maxmart|palace mall|game stores|china mall|koala|marina mall|jumia|tonaton|kikuu|citydia|all needs|mega mart) /.test(n)) return "shopping";
  if (/ (?:kfc|papaye|pizzaman|chickenman|papa s pizza|burger king|starbites|chop bar|glovo|food court|bolt food|jumia food|frankies|barcelos) /.test(n)) return "food";
  if (/ (?:hospital|clinic|pharmacy|chemist|nhis|polyclinic|medical|diagnostic|laboratory|ernest chemist|mpharma) /.test(n)) return "health";
  if (/ (?:school|college|university|academy|waec|ges|polytechnic|montessori) /.test(n)) return "education";
  if (/ (?:church|chapel|ministry|ministries|mosque|assemblies of god|pentecost|methodist|presbyterian|catholic|adventist|icgc|lighthouse) /.test(n)) return "giving";
  return null;
}

/** What a payment's reference says it was for, or null (left to the usual rules). */
export function referenceCategory(reference: string | null): Movement["suggested"] {
  const r = (reference ?? "").toLowerCase();
  if (!r) return null;
  if (/\b(?:food|chop|lunch|supper|dinner|breakfast|groceries|grocery|market|provisions?|aduane|nnuane)\b/.test(r)) return "food";
  if (/\b(?:transport|trotro|taxi|uber|bolt|yango|fuel|petrol|bus|fare|car)\b/.test(r)) return "transport";
  if (/\b(?:rent|landlord|housing|room)\b/.test(r)) return "housing";
  if (/\b(?:school|fees?|tuition|books?|exam|sukuu)\b/.test(r)) return "education";
  if (/\b(?:hospital|clinic|medicine|drugs?|pharmacy|health|nhis)\b/.test(r)) return "health";
  if (/\b(?:church|tithe|offering|donation|gift|funeral|wedding|ayie)\b/.test(r)) return "giving";
  if (/\b(?:savings?|susu|save)\b/.test(r)) return "savings";
  if (/\b(?:stock|goods|supplier|business|shop)\b/.test(r)) return "business";
  return null;
}

/** Payments made in the app, as movements (ID prefixed "tx-"). Drafts the user never sent are left out. */
export function paymentMovements(db: Database, userId: string, now: Date): Movement[] {
  const accounts = new AccountRepository(db).allAccountsOf(userId, now);
  const transactions = new TransactionRepository(db);
  const out: Movement[] = [];
  for (const stored of transactions.listByUser(userId, 10_000)) {
    const tx = stored.transaction;
    const status = DONE.includes(tx.status) ? "done" : ENDED.includes(tx.status) ? "failed" : UNDER_WAY.includes(tx.status) ? "pending" : null;
    if (status === null) continue;
    const source = accounts.find((a) => a.id === tx.details.sourceAccountId);
    const rid = tx.details.recipientId;
    const context = transactions.getContext(tx.id);
    const bill = parseBillRecipient(rid);
    const biller = bill ? findBiller(bill.billerId) : null;
    const cash = parseCashRecipient(rid);
    const bank = parseBankRecipient(rid);
    const own = accounts.find((a) => a.id === rid);
    const base = {
      id: `tx-${tx.id}`,
      at: stored.createdAt,
      amount: tx.details.amount,
      fee: status === "done" ? (tx.details.fee ?? pesewas(0)) : pesewas(0),
      accountId: tx.details.sourceAccountId,
      accountName: source?.displayName ?? "—",
      status,
      suggested: null,
      demo: false,
    } as const;
    if (biller) {
      const topup = biller.category === "airtime" || biller.category === "data";
      out.push({ ...base, direction: "out", counterparty: biller.name, kind: topup ? "airtime_data" : "bill", billCategory: biller.category });
    } else if (cash) {
      out.push({ ...base, direction: cash.kind === "cash_in" ? "in" : "out", counterparty: findAgent(cash.agentCode)?.name ?? null, kind: cash.kind, billCategory: null });
    } else if (own) {
      out.push({ ...base, direction: "out", counterparty: own.displayName, kind: "own_transfer", billCategory: null });
    } else if (bank) {
      out.push({ ...base, direction: "out", counterparty: context?.recipientName ?? findBank(bank.bankCode)?.name ?? null, kind: "bank_transfer", billCategory: null });
    } else {
      out.push({ ...base, direction: "out", counterparty: context?.recipientName ?? null, kind: "send", billCategory: null });
    }
  }
  return out;
}

const totalsView = (t: Totals) => ({
  money_in_minor: t.moneyIn,
  money_out_minor: t.moneyOut,
  fees_minor: t.fees,
  moved_between_own_accounts_minor: t.moved,
  count_in: t.countIn,
  count_out: t.countOut,
});

export const summaryView = (s: InsightSummary) => ({
  from: s.range.from,
  to: s.range.to,
  previous_from: s.previousRange.from,
  previous_to: s.previousRange.to,
  totals: totalsView(s.totals),
  previous: s.previous ? totalsView(s.previous) : null,
  spending: s.spending.map((c) => ({ category: c.category, amount_minor: c.amount, count: c.count, previous_minor: c.previous })),
  income: s.income.map((c) => ({ category: c.category, amount_minor: c.amount, count: c.count, previous_minor: c.previous })),
  people: s.people.map((p) => ({ name: p.name, amount_minor: p.amount, count: p.count })),
  recurring: s.recurring.map((r) => ({ name: r.name, category: r.category, typical_minor: r.typical, months: r.months, typical_day: r.typicalDay, last_on: r.lastOn })),
  unusual: s.unusual.map((u) =>
    u.kind === "large_payment"
      ? { kind: u.kind, movement_id: u.movementId, name: u.name, category: u.category, amount_minor: u.amount, typical_minor: u.typical, on: u.on }
      : { kind: u.kind, category: u.category, amount_minor: u.amount, previous_minor: u.previous },
  ),
  gaps: s.gaps.map((g) => (g.kind === "pending" ? { kind: g.kind, count: g.count, amount_minor: g.amount } : g)),
});

const CategoryBody = z.strictObject({ category: z.string().max(30).nullable() });

export function createInsightsApi(deps: InsightsDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const repo = new InsightsRepository(deps.db);
  const signed = signedIn(deps.authenticate);
  const movementsOf = (userId: string) => [...repo.statementLines(userId), ...paymentMovements(deps.db, userId, now()), ...menuMovements(deps.db, userId), ...walletMovements(deps.db, userId)].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const periodOf = (query: Record<string, string | undefined>) => INSIGHT_PERIODS.find((p) => p === (query.period ?? "month")) ?? null;

  const router = new Router();

  router.add(
    "GET",
    "/insights/summary",
    signed(async (request, _p, userId) => {
      const period = periodOf(request.query);
      if (!period) return problem(400, "invalid_request", "Use period=week, month or last_month.");
      return json(200, summaryView(insightSummary(movementsOf(userId), repo.corrections(userId), period, now())));
    }),
  );

  router.add(
    "GET",
    "/insights/movements",
    signed(async (request, _p, userId) => {
      const period = periodOf(request.query);
      if (!period) return problem(400, "invalid_request", "Use period=week, month or last_month.");
      const range = reportRange(period, now());
      const corrections = repo.corrections(userId);
      const shown = movementsOf(userId)
        .filter((m) => {
          const day = dayOf(new Date(m.at));
          return day >= range.from && day <= range.to;
        })
        .reverse();
      return json(200, {
        from: range.from,
        to: range.to,
        movements: shown.map((m) => ({
          id: m.id,
          at: m.at,
          direction: m.direction,
          amount_minor: m.amount,
          fee_minor: m.fee,
          account_id: m.accountId,
          account_name: m.accountName,
          counterparty: m.counterparty,
          kind: m.kind,
          bill_category: m.billCategory,
          status: m.status,
          suggested: m.suggested,
          demo: m.demo,
          category: categoryOf(m, corrections),
          rule_category: ruleCategory(m),
          corrected: corrections.has(m.id),
        })),
      });
    }),
  );

  router.add(
    "PUT",
    "/insights/movements/:id/category",
    signed(async (request, { id }, userId) => {
      const body = CategoryBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const movement = movementsOf(userId).find((m) => m.id === id);
      const checked = checkCorrection(movement, body.data.category);
      if (!checked.ok) return problem(checked.error === "not_found" ? 404 : 400, checked.error, checked.message);
      repo.setCorrection(userId, id!, checked.category, now());
      const corrections = repo.corrections(userId);
      return json(200, { id, category: categoryOf(movement!, corrections), rule_category: ruleCategory(movement!), corrected: corrections.has(id!) });
    }),
  );

  // Monthly budgets per spending category: this month's spending (same numbers as the summary)
  // against each limit the person set. A budget only warns; nothing is ever blocked by it.
  const budgets = (userId: string) => {
    const rows = deps.db.prepare("SELECT category, max_minor FROM category_budgets WHERE user_id = ? ORDER BY category").all(userId) as Array<{ category: string; max_minor: number }>;
    if (rows.length === 0) return [];
    const spent = new Map(insightSummary(movementsOf(userId), repo.corrections(userId), "month", now()).spending.map((c) => [c.category as string, Number(c.amount)]));
    return rows.map((r) => ({ category: r.category, max_minor: r.max_minor, spent_minor: spent.get(r.category) ?? 0 }));
  };
  router.add("GET", "/insights/budgets", signed(async (_r, _p, userId) => json(200, { budgets: budgets(userId) })));
  router.add(
    "PUT",
    "/insights/budgets/:category",
    signed(async (request, params, userId) => {
      const category = params.category!;
      if (!(OUT_CATEGORIES as readonly string[]).includes(category) || category === "savings") return problem(400, "invalid_category", "Choose one of the spending categories.");
      const body = z.strictObject({ max_minor: z.number().int().positive().max(100_000_000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const at = now().toISOString();
      deps.db
        .prepare("INSERT INTO category_budgets (user_id, category, max_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, category) DO UPDATE SET max_minor = excluded.max_minor, updated_at = excluded.updated_at")
        .run(userId, category, body.data.max_minor, at, at);
      return json(200, { budget: budgets(userId).find((b) => b.category === category) });
    }),
  );
  router.add(
    "DELETE",
    "/insights/budgets/:category",
    signed(async (_r, params, userId) => {
      const removed = Number(deps.db.prepare("DELETE FROM category_budgets WHERE user_id = ? AND category = ?").run(userId, params.category!).changes);
      return removed ? json(200, { removed: true }) : problem(404, "not_found", "No budget for that.");
    }),
  );

  return router.handler();
}
