/**
 * Business endpoints (BIZ-001, part 1):
 *
 *   GET  /business/profile                 the user's business, or null
 *   PUT  /business/profile                 create it, or change its name and trade
 *   GET  /business/entries?from=&to=       sales and expenses (newest first), cancelled ones included
 *   POST /business/entries                 record a sale or expense (Idempotency-Key required)
 *   POST /business/entries/:id/void        cancel a wrong record, with a reason
 *   GET  /business/summary?period=today|week|month   (or from=&to=) money in, money out, and what may be missing
 *
 * These are the owner's own records. Nothing here moves money or talks to a provider.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import {
  checkProfile,
  ENTRY_KINDS,
  PAYMENT_METHODS,
  periodRange,
  PERIODS,
  recordEntry,
  summarizeBusiness,
  voidEntry,
  type BusinessEntry,
  type BusinessProfile,
  type BusinessResult,
  type BusinessSummary,
  type DayRange,
} from "../business.js";
import { pesewas } from "../money.js";
import { BusinessRepository, type Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type ApiRequest, type ApiResponse, type Authenticate, type Handler } from "./http.js";

export type BusinessDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

const ProfileBody = z.strictObject({ name: z.string().max(200), trade: z.string().max(200).nullable() });
const EntryBody = z.strictObject({
  kind: z.enum(ENTRY_KINDS),
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  category: z.string().max(30),
  method: z.enum(PAYMENT_METHODS),
  note: z.string().max(500).nullable(),
  occurred_on: z.string().max(20),
});
const VoidBody = z.strictObject({ reason: z.string().max(500) });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const profileView = (p: BusinessProfile) => ({ id: p.id, name: p.name, trade: p.trade, created_at: p.createdAt });
export const entryView = (e: BusinessEntry) => ({
  id: e.id,
  kind: e.kind,
  amount_minor: e.amount,
  category: e.category,
  method: e.method,
  note: e.note,
  occurred_on: e.occurredOn,
  created_at: e.createdAt,
  voided_at: e.voidedAt,
  void_reason: e.voidReason,
});
export const summaryView = (s: BusinessSummary) => ({
  from: s.range.from,
  to: s.range.to,
  sales_minor: s.sales,
  expenses_minor: s.expenses,
  // Named for what it is: money in minus money out from the records. Not profit.
  recorded_net_minor: s.net,
  sales_count: s.salesCount,
  expenses_count: s.expensesCount,
  sales_by_category: s.salesByCategory.map((c) => ({ category: c.category, amount_minor: c.amount })),
  expenses_by_category: s.expensesByCategory.map((c) => ({ category: c.category, amount_minor: c.amount })),
  by_method: Object.fromEntries(Object.entries(s.byMethod).map(([m, v]) => [m, { in_minor: v.in, out_minor: v.out }])),
  days_counted: s.daysCounted,
  gaps: s.gaps,
});

export function createBusinessApi(deps: BusinessDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const repo = new BusinessRepository(deps.db);
  const signed = signedIn(deps.authenticate);

  /** Business routes need a business profile first. */
  const asBusiness = (handle: (request: ApiRequest, params: Record<string, string>, businessId: string) => Promise<ApiResponse>) =>
    signed(async (request, params, userId) => {
      const profile = repo.profileForUser(userId);
      return profile ? handle(request, params, profile.id) : problem(404, "no_business", "Set up your business first.");
    });

  const fromCore = (r: Extract<BusinessResult<unknown>, { ok: false }>): ApiResponse =>
    problem(r.error === "not_found" ? 404 : r.error === "already_voided" || r.error === "duplicate_entry" ? 409 : 400, r.error, r.message);

  /** ?period=… or ?from=…&to=…; null if neither is valid. */
  const rangeOf = (query: Record<string, string | undefined>): DayRange | null => {
    if (query.from !== undefined || query.to !== undefined) {
      const { from, to } = query;
      return from && to && DAY.test(from) && DAY.test(to) && from <= to ? { from, to } : null;
    }
    const period = PERIODS.find((p) => p === (query.period ?? "today"));
    return period ? periodRange(period, now()) : null;
  };

  const router = new Router();

  router.add(
    "GET",
    "/business/profile",
    signed(async (_r, _p, userId) => {
      const profile = repo.profileForUser(userId);
      return json(200, { profile: profile ? profileView(profile) : null });
    }),
  );

  router.add(
    "PUT",
    "/business/profile",
    signed(async (request, _p, userId) => {
      const body = ProfileBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const checked = checkProfile(body.data);
      if (!checked.ok) return fromCore(checked);
      const existed = repo.profileForUser(userId) !== null;
      const id = `biz_${createHash("sha256").update(userId).digest("hex").slice(0, 20)}`;
      const profile = repo.saveProfile(userId, id, checked.value, now());
      return json(existed ? 200 : 201, { profile: profileView(profile) });
    }),
  );

  router.add(
    "GET",
    "/business/entries",
    asBusiness(async (request, _p, businessId) => {
      const filtered = request.query.from !== undefined || request.query.to !== undefined;
      const range = filtered ? rangeOf(request.query) : undefined;
      if (range === null) return problem(400, "invalid_request", "Give from and to as YYYY-MM-DD, from first.");
      return json(200, { entries: repo.entries(businessId, range).map(entryView) });
    }),
  );

  router.add(
    "POST",
    "/business/entries",
    asBusiness(async (request, _p, businessId) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters).");
      const body = EntryBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      // The same key always gives the same record ID, so a retry can't record a sale twice.
      const id = `bze_${createHash("sha256").update(`${businessId}|${key}`).digest("hex").slice(0, 24)}`;
      const b = body.data;
      const existing = repo.entry(businessId, id);
      if (existing) {
        const same = existing.kind === b.kind && existing.amount === b.amount_minor && existing.category === b.category && existing.method === b.method && existing.occurredOn === b.occurred_on;
        return same ? json(200, { ...entryView(existing), replayed: true }) : problem(409, "idempotency_conflict", "This request key was already used for a different record.");
      }
      const result = recordEntry([], { id, kind: b.kind, amount: pesewas(b.amount_minor), category: b.category, method: b.method, note: b.note, occurredOn: b.occurred_on, now: now() });
      if (!result.ok) return fromCore(result);
      repo.add(businessId, result.value);
      return json(201, entryView(result.value));
    }),
  );

  router.add(
    "POST",
    "/business/entries/:id/void",
    asBusiness(async (request, { id }, businessId) => {
      const body = VoidBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = voidEntry(repo.entry(businessId, id ?? ""), body.data.reason, now());
      if (!result.ok) return fromCore(result);
      repo.saveVoid(businessId, result.value);
      return json(200, entryView(result.value));
    }),
  );

  router.add(
    "GET",
    "/business/summary",
    asBusiness(async (request, _p, businessId) => {
      const range = rangeOf(request.query);
      if (!range) return problem(400, "invalid_request", "Use period=today, week or month, or from and to as YYYY-MM-DD.");
      return json(200, summaryView(summarizeBusiness(repo.entries(businessId, range), range, now())));
    }),
  );

  return router.handler();
}
