/**
 * Safety endpoints (PRD FRAUD-001: temporary restrictions, user reports):
 *
 *   GET  /safety               is sending paused (and until when), and the user's scam reports
 *   POST /safety/pause         { duration: "1h" | "24h" | "until_resumed" }  pause sending money
 *   POST /safety/resume        end the user's own pause
 *   POST /safety/reports       { reason, transaction_id? }  report a scam, or someone using the account
 *
 * A pause stops new payments, bills and cash withdrawals from being prepared,
 * confirmed or approved (payments.ts enforces it). Money coming in, balances,
 * history and rules between the user's own accounts keep working.
 *
 * The user can end only their own pause. An automatic one (after several
 * declined approvals) ends on its own, or when an authorised reviewer lifts
 * it: someone holding the phone shouldn't be able to undo it.
 *
 * Every report and automatic pause is flagged for authorised review.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pauseEnds, PAUSE_DURATIONS, type Pause } from "../risk.js";
import { FRAUD_REASONS, PauseRepository, RiskRepository, TransactionRepository, type Database, type FraudReport } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type SafetyDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

const PauseBody = z.strictObject({ duration: z.enum(PAUSE_DURATIONS) });
const ReportBody = z.strictObject({ reason: z.enum(FRAUD_REASONS), transaction_id: z.string().min(1).max(100).optional() });
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);

const pauseView = (p: Pause) => ({ id: p.id, kind: p.kind, reason: p.reason, started_at: p.startedAt, ends_at: p.endsAt });
const reportView = (r: FraudReport) => ({ id: r.id, transaction_id: r.transactionId, reason: r.reason, channel: r.channel, status: r.status, created_at: r.createdAt });

export function createSafetyApi(deps: SafetyDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const pauses = new PauseRepository(deps.db);
  const risks = new RiskRepository(deps.db);
  const transactions = new TransactionRepository(deps.db);
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add(
    "GET",
    "/safety",
    signed(async (_r, _p, userId) => {
      const pause = pauses.active(userId, now());
      return json(200, { pause: pause ? pauseView(pause) : null, reports: risks.reports(userId).map(reportView) });
    }),
  );

  router.add(
    "POST",
    "/safety/pause",
    signed(async (request, _p, userId) => {
      const body = PauseBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const at = now();
      const current = pauses.active(userId, at);
      if (current) return problem(409, "already_paused", "Sending is already paused.", { pause: pauseView(current) });
      const pause = pauses.start(userId, { kind: "self", reason: "user_request", endsAt: pauseEnds(body.data.duration, at) }, at);
      return json(201, { pause: pauseView(pause) });
    }),
  );

  router.add(
    "POST",
    "/safety/resume",
    signed(async (request, _p, userId) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const at = now();
      const current = pauses.active(userId, at);
      if (!current) return json(200, { pause: null });
      if (current.kind === "automatic") {
        return problem(409, "automatic_pause", "This pause ends on its own, or after a review. It can't be turned off here.", { pause: pauseView(current) });
      }
      pauses.lift(userId, current.id, "user", at);
      // A user's own pause may sit under another; report what is left.
      const left = pauses.active(userId, at);
      return json(200, { pause: left ? pauseView(left) : null });
    }),
  );

  router.add(
    "POST",
    "/safety/reports",
    signed(async (request, _p, userId) => {
      const body = ReportBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const id = body.data.transaction_id ?? null;
      if (id !== null) {
        const stored = transactions.get(id);
        if (!stored || stored.userId !== userId) return problem(404, "not_found", "No such transaction.");
      }
      // A payment that hasn't been sent is stopped; one already sent is for the review (and a dispute).
      const stopped = id !== null && transactions.apply(id, { type: "cancel" }, now()).ok;
      const report = risks.report(userId, { id: `FR-${randomUUID()}`, transactionId: id, reason: body.data.reason, channel: "safety_screen" }, now());
      return json(201, { report: reportView(report), stopped });
    }),
  );

  return router.handler();
}
