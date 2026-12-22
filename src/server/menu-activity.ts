/**
 * Activity for payments made in the person's own network or bank menu (USSD), before a payment
 * partner. The app records what the person asked for when they start it; it ends with the
 * network's own message (read by the Android app) or with the person saying how it went.
 *
 *   GET   /menu-activity        newest first (at most 200)
 *   POST  /menu-activity        { kind, provider, code, amount_minor?, counterparty?, reference? }
 *   PATCH /menu-activity/:id    { status: successful | failed | unknown, by: network | person, text? }
 *
 * Nothing here moves money. A message that looks like it holds a PIN or code is refused.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

const SECRET = /\b(pin|password|passcode|otp|one[- ]time|verification code|secret code)\b/i;

const Start = z.strictObject({
  kind: z.enum(["send", "bill", "bank_send", "loan", "data", "cash_out", "cash_in", "airtime"]),
  provider: z.string().trim().min(1).max(40),
  code: z.string().regex(/^\*[\d*]{1,15}#$/),
  amount_minor: z.number().int().positive().max(10_000_000).nullable().optional(),
  counterparty: z.string().trim().max(60).nullable().optional(),
  reference: z.string().trim().max(40).nullable().optional(),
});
const Finish = z.strictObject({
  status: z.enum(["successful", "failed", "unknown"]),
  by: z.enum(["network", "person"]),
  text: z.string().trim().max(300).nullable().optional(),
});

type Row = { id: string; kind: string; provider: string; code: string; amount_minor: number | null; counterparty: string | null; reference: string | null; status: string; status_by: string | null; network_text: string | null; created_at: string; updated_at: string };

export function createMenuActivityApi(deps: { db: Database; authenticate: Authenticate; now?: () => Date }): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add(
    "GET",
    "/menu-activity",
    signed(async (_r, _p, userId) => {
      const rows = deps.db.prepare("SELECT id, kind, provider, code, amount_minor, counterparty, reference, status, status_by, network_text, created_at, updated_at FROM menu_activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 200").all(userId) as Row[];
      return json(200, { activity: rows });
    }),
  );

  router.add(
    "POST",
    "/menu-activity",
    signed(async (request, _p, userId) => {
      const body = Start.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const b = body.data;
      if (SECRET.test(`${b.counterparty ?? ""} ${b.reference ?? ""}`)) return problem(400, "secret_in_request", "Activity never holds a PIN or code.");
      const id = `mnu_${randomUUID()}`;
      const at = now().toISOString();
      deps.db
        .prepare("INSERT INTO menu_activity (id, user_id, kind, provider, code, amount_minor, counterparty, reference, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'started', ?, ?)")
        .run(id, userId, b.kind, b.provider, b.code, b.amount_minor ?? null, b.counterparty || null, b.reference || null, at, at);
      return json(201, { id });
    }),
  );

  router.add(
    "PATCH",
    "/menu-activity/:id",
    signed(async (request, params, userId) => {
      const body = Finish.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const { status, by, text } = body.data;
      if (text && SECRET.test(text.replace(/\b(?:enter|type)\s+(?:your\s+)?(?:mm\s+)?pin\b.*$/i, ""))) return problem(400, "secret_in_request", "Activity never holds a PIN or code.");
      const row = deps.db.prepare("SELECT status, status_by FROM menu_activity WHERE id = ? AND user_id = ?").get(params.id ?? "", userId) as { status: string; status_by: string | null } | undefined;
      if (!row) return problem(404, "not_found", "No such activity.");
      // The network's own message wins over what the person said; the person can't overwrite it.
      if (row.status_by === "network" && by === "person") return problem(409, "network_answered", "The network already said how this ended.");
      deps.db
        .prepare("UPDATE menu_activity SET status = ?, status_by = ?, network_text = COALESCE(?, network_text), updated_at = ? WHERE id = ? AND user_id = ?")
        .run(status, by, text ?? null, now().toISOString(), params.id ?? "", userId);
      return json(200, { updated: true });
    }),
  );

  return router.handler();
}
