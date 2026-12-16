/**
 * Bill endpoints (PRD BILL-001), apart from paying (POST /bills/prepare, in payments.ts):
 *
 *   GET    /bills/billers       the biller catalogue (all DEMO), with saved billers first
 *   POST   /bills/lookup        check a reference with the biller: the name on record and amount due
 *   GET    /bills/saved         billers the user saved
 *   POST   /bills/saved         save a biller and reference (checked with the biller first)
 *   DELETE /bills/saved/:id
 *   PUT    /bills/saved/:id/reminder   remind me N days before day D of each month
 *   DELETE /bills/saved/:id/reminder
 *
 * References (meter, customer and phone numbers) are only ever returned masked.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { DEMO_BILLERS, DEMO_REFERENCES, REFERENCE_WORDS, findBiller, lookupBill, maskReference, type Biller } from "../billers.js";
import type { Database } from "../db/index.js";
import { checkReminder, nextDueDate } from "../reminders.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type BillsDeps = { db: Database; authenticate: Authenticate; now?: () => Date; newId?: () => string };

const LookupBody = z.strictObject({ biller_id: z.string().min(1).max(50), reference: z.string().min(1).max(30) });
const SaveBody = z.strictObject({ biller_id: z.string().min(1).max(50), reference: z.string().min(1).max(30), nickname: z.string().trim().min(1).max(30).optional() });

/** Saving more than this many billers is refused (keeps the list usable). */
export const MAX_SAVED_BILLERS = 20;

const billerView = (b: Biller) => ({
  id: b.id,
  name: b.name,
  category: b.category,
  kind: b.kind,
  reference: b.reference,
  reference_label: REFERENCE_WORDS[b.reference],
  min_minor: b.min,
  max_minor: b.max,
  bundles: b.bundles?.map((x) => ({ id: x.id, label: x.label, price_minor: x.price })) ?? null,
  network: b.network ?? null,
  demo_reference: DEMO_REFERENCES[b.id] ?? null,
  demo: true,
});

type SavedRow = { id: string; biller_id: string; reference: string; nickname: string | null; created_at: string };

export function createBillsApi(deps: BillsDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `sb_${randomUUID()}`);
  const signed = signedIn(deps.authenticate);
  const db = deps.db;

  const savedOf = (userId: string) =>
    (db.prepare("SELECT id, biller_id, reference, nickname, created_at FROM saved_billers WHERE user_id = ? ORDER BY created_at, id").all(userId) as SavedRow[]).flatMap((row) => {
      const biller = findBiller(row.biller_id);
      if (!biller) return [];
      const looked = lookupBill(biller.id, row.reference);
      return [
        {
          id: row.id,
          biller_id: biller.id,
          biller_name: biller.name,
          nickname: row.nickname,
          reference_masked: maskReference(biller, row.reference),
          customer_name: looked.ok ? looked.value.customerName : null,
          reminder: reminderOf(row.id),
        },
      ];
    });

  const reminderOf = (savedId: string) => {
    const r = db.prepare("SELECT due_day, days_before FROM bill_reminders WHERE saved_biller_id = ?").get(savedId) as { due_day: number; days_before: number } | undefined;
    return r ? { due_day: r.due_day, days_before: r.days_before, next_due: nextDueDate(r.due_day, now()) } : null;
  };
  const ownSaved = (userId: string, id: string) => db.prepare("SELECT id FROM saved_billers WHERE id = ? AND user_id = ?").get(id, userId) !== undefined;

  const router = new Router();

  router.add("GET", "/bills/billers", signed(async (_r, _p, userId) => json(200, { billers: DEMO_BILLERS.map(billerView), saved: savedOf(userId) })));

  router.add(
    "POST",
    "/bills/lookup",
    signed(async (request) => {
      const body = LookupBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const looked = lookupBill(body.data.biller_id, body.data.reference);
      if (!looked.ok) return problem(looked.error === "unknown_biller" ? 404 : looked.error === "invalid_reference" ? 400 : 422, looked.error, looked.message);
      const v = looked.value;
      return json(200, { biller_id: v.billerId, reference_masked: v.referenceMasked, customer_name: v.customerName, outstanding_minor: v.outstanding, demo: true });
    }),
  );

  router.add("GET", "/bills/saved", signed(async (_r, _p, userId) => json(200, { saved: savedOf(userId) })));

  router.add(
    "POST",
    "/bills/saved",
    signed(async (request, _p, userId) => {
      const body = SaveBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const looked = lookupBill(body.data.biller_id, body.data.reference);
      if (!looked.ok) return problem(looked.error === "unknown_biller" ? 404 : looked.error === "invalid_reference" ? 400 : 422, looked.error, looked.message);
      const existing = db.prepare("SELECT id FROM saved_billers WHERE user_id = ? AND biller_id = ? AND reference = ?").get(userId, looked.value.billerId, looked.value.reference) as
        | { id: string }
        | undefined;
      if (existing) return json(200, { saved: savedOf(userId).find((s) => s.id === existing.id), already_saved: true });
      const count = (db.prepare("SELECT count(*) AS n FROM saved_billers WHERE user_id = ?").get(userId) as { n: number }).n;
      if (count >= MAX_SAVED_BILLERS) return problem(409, "too_many_saved", `You can save up to ${MAX_SAVED_BILLERS} billers. Remove one first.`);
      const id = newId();
      db.prepare("INSERT INTO saved_billers (id, user_id, biller_id, reference, nickname, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        id,
        userId,
        looked.value.billerId,
        looked.value.reference,
        body.data.nickname ?? null,
        now().toISOString(),
      );
      return json(201, { saved: savedOf(userId).find((s) => s.id === id) });
    }),
  );

  // A reminder only reminds: paying still goes through the normal steps and the provider's approval.
  router.add(
    "PUT",
    "/bills/saved/:id/reminder",
    signed(async (r, { id }, userId) => {
      if (!ownSaved(userId, id!)) return problem(404, "not_found", "No such saved biller.");
      const body = z.strictObject({ due_day: z.number().int(), days_before: z.number().int() }).safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      const setting = { dueDay: body.data.due_day, daysBefore: body.data.days_before };
      const checked = checkReminder(setting);
      if (!checked.ok) return problem(422, "invalid_reminder", checked.message);
      db.prepare(
        `INSERT INTO bill_reminders (saved_biller_id, user_id, due_day, days_before, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (saved_biller_id) DO UPDATE SET due_day = excluded.due_day, days_before = excluded.days_before, updated_at = excluded.updated_at`,
      ).run(id!, userId, setting.dueDay, setting.daysBefore, now().toISOString());
      return json(200, { saved: savedOf(userId).find((s) => s.id === id) });
    }),
  );
  router.add(
    "DELETE",
    "/bills/saved/:id/reminder",
    signed(async (_r, { id }, userId) => {
      if (!ownSaved(userId, id!)) return problem(404, "not_found", "No such saved biller.");
      db.prepare("DELETE FROM bill_reminders WHERE saved_biller_id = ?").run(id!);
      return json(200, { saved: savedOf(userId).find((s) => s.id === id) });
    }),
  );
  router.add(
    "DELETE",
    "/bills/saved/:id",
    signed(async (_r, { id }, userId) => {
      const result = db.prepare("DELETE FROM saved_billers WHERE id = ? AND user_id = ?").run(id!, userId);
      return Number(result.changes) === 0 ? problem(404, "not_found", "No such saved biller.") : json(200, { removed: id });
    }),
  );

  return router.handler();
}
