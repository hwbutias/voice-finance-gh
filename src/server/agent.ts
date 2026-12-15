/**
 * Agent endpoints (PRD: GET /agents/float, POST /agents/reconcile):
 *
 *   GET  /agent/dashboard?network=all|mtn|telecel|at   float, cash, today's totals, alerts, latest reconciliation,
 *                                                      plus each network's float, alert thresholds and commission rates
 *   GET  /agent/transactions
 *   POST /agent/transactions        start a cash-in / cash-out (Idempotency-Key required); stays pending
 *   POST /agent/float-alerts        set a low-float alert
 *   POST /agent/reconcile           counted cash vs records vs what each network reports
 *   GET  /agent/reconciliations
 *
 * The agent can't confirm their own transactions: confirmation comes from the
 * network. settle() is for the provider-notification side (and the dev server).
 * Only users registered as agents can use these endpoints.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import {
  AGENT_NETWORKS,
  availableCash,
  availableFloat,
  lowFloatAlerts,
  reconcile,
  setFloatAlert,
  settleAgentTransaction,
  startAgentTransaction,
  summarize,
  type AgentLedger,
  type AgentNetwork,
  type AgentResult,
  type AgentTransaction,
  type NetworkFilter,
} from "../agent.js";
import { pesewas, type Pesewas } from "../money.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";
import { AgentRepository, type Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type ApiRequest, type ApiResponse, type Authenticate, type Handler } from "./http.js";

export type AgentDeps = {
  db: Database;
  authenticate: Authenticate;
  /** Each network's float as the network reports it (null: couldn't reach it). */
  reportedFloats: (agentId: string, ledger: AgentLedger) => Promise<Record<AgentNetwork, Pesewas | null>>;
  now?: () => Date;
};

const network = z.enum(AGENT_NETWORKS);
const StartBody = z.strictObject({
  kind: z.enum(["cash_in", "cash_out"]),
  network,
  customer_phone: z.string().min(1).max(30),
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
const AlertBody = z.strictObject({ network, threshold_minor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });
const ReconcileBody = z.strictObject({ counted_cash_minor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });

export function createAgentApi(deps: AgentDeps): {
  handler: Handler;
  settle: (transactionId: string, outcome: "confirmed" | "failed", providerReference: string) => AgentResult<AgentLedger> | null;
} {
  const now = deps.now ?? (() => new Date());
  const repo = new AgentRepository(deps.db);
  const signed = signedIn(deps.authenticate);

  /** Only registered agents get through; everyone else gets 403. */
  const asAgent = (handle: (request: ApiRequest, agentId: string) => Promise<ApiResponse>) =>
    signed(async (request, _params, userId) => {
      const agentId = repo.agentIdForUser(userId);
      return agentId ? handle(request, agentId) : problem(403, "not_an_agent", "Agent mode is only for registered agents.");
    });

  const txView = (t: AgentTransaction) => {
    const phone = normalizeGhanaPhone(t.customerPhoneE164);
    return {
      id: t.id,
      kind: t.kind,
      network: t.network,
      amount_minor: t.amount,
      commission_minor: t.commission,
      customer_phone_masked: phone.ok ? maskPhone(phone.phone) : null,
      status: t.status,
      provider_reference: t.providerReference,
      created_at: t.createdAt,
      settled_at: t.settledAt,
      // Cash must not change hands for a cash-out until the network confirms.
      release_cash: t.kind === "cash_out" && t.status === "confirmed",
    };
  };

  const fromCore = (r: Extract<AgentResult<unknown>, { ok: false }>): ApiResponse => {
    const code = r.error === "not_found" ? 404 : r.error === "invalid_amount" || r.error === "invalid_phone" ? 400 : r.error === "insufficient_float" || r.error === "insufficient_cash" ? 422 : 409;
    return problem(code, r.error, r.message);
  };

  const router = new Router();

  router.add(
    "GET",
    "/agent/dashboard",
    asAgent(async (request, agentId) => {
      const filterParam = request.query.network ?? "all";
      const filter = (["all", ...AGENT_NETWORKS] as const).find((n) => n === filterParam);
      if (!filter) return problem(400, "invalid_request", "Unknown network.");
      const ledger = repo.load(agentId)!;
      const summary = summarize(ledger, filter as NetworkFilter, now());
      const latest = repo.reconciliations(agentId).at(-1) ?? null;
      return json(200, {
        filter,
        float_minor: summary.float,
        cash_minor: summary.cash,
        available: {
          cash_minor: availableCash(ledger),
          float_minor: Object.fromEntries(AGENT_NETWORKS.map((n) => [n, availableFloat(ledger, n)])),
        },
        today: { deposits_minor: summary.deposits, withdrawals_minor: summary.withdrawals, commissions_minor: summary.commissions, count: summary.count, pending: summary.pending },
        low_float: lowFloatAlerts(ledger).map((a) => ({ network: a.network, threshold_minor: a.threshold, available_minor: a.available })),
        reconciliation: latest ? { at: latest.at, status: latest.status } : null,
        // The agent's own settings and records, so the app can show live estimates (e.g. commission while typing).
        floats_minor: ledger.floats,
        alerts: ledger.alerts.map((a) => ({ network: a.network, threshold_minor: a.threshold })),
        commission_schedule: Object.fromEntries(
          AGENT_NETWORKS.map((n) => [n, { basis_points: ledger.commissionSchedule[n].basisPoints, min_minor: ledger.commissionSchedule[n].min, max_minor: ledger.commissionSchedule[n].max }]),
        ),
      });
    }),
  );

  router.add(
    "GET",
    "/agent/transactions",
    asAgent(async (_r, agentId) => json(200, { transactions: repo.load(agentId)!.transactions.slice().reverse().map(txView) })),
  );

  router.add(
    "POST",
    "/agent/transactions",
    asAgent(async (request, agentId) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters).");
      const body = StartBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      // The same key always maps to the same transaction ID, so a retry can't record it twice.
      const id = `agt_${createHash("sha256").update(`${agentId}|${key}`).digest("hex").slice(0, 24)}`;

      const existing = repo.load(agentId)!.transactions.find((t) => t.id === id);
      if (existing) {
        const phone = normalizeGhanaPhone(body.data.customer_phone);
        const same = existing.kind === body.data.kind && existing.network === body.data.network && existing.amount === body.data.amount_minor && phone.ok && phone.phone.e164 === existing.customerPhoneE164;
        return same ? json(200, { ...txView(existing), replayed: true }) : problem(409, "idempotency_conflict", "This request key was already used for a different transaction.");
      }
      const result = repo.update(
        agentId,
        (l) => startAgentTransaction(l, { id, kind: body.data.kind, network: body.data.network, amount: pesewas(body.data.amount_minor), customerPhone: body.data.customer_phone, now: now() }),
        now(),
      );
      if (!result) return problem(404, "not_found", "Agent not found.");
      if (!result.ok) return fromCore(result);
      const created = result.value.transactions.find((t) => t.id === id)!;
      return json(201, txView(created));
    }),
  );

  router.add(
    "POST",
    "/agent/float-alerts",
    asAgent(async (request, agentId) => {
      const body = AlertBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      repo.update(agentId, (l) => ({ ok: true, value: setFloatAlert(l, body.data.network, pesewas(body.data.threshold_minor)) }), now());
      return json(200, { alerts: repo.load(agentId)!.alerts.map((a) => ({ network: a.network, threshold_minor: a.threshold })) });
    }),
  );

  router.add(
    "POST",
    "/agent/reconcile",
    asAgent(async (request, agentId) => {
      const body = ReconcileBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const ledger = repo.load(agentId)!;
      const reported = await deps.reportedFloats(agentId, ledger);
      const result = reconcile(ledger, { reportedFloats: reported, countedCash: pesewas(body.data.counted_cash_minor), now: now() });
      repo.saveReconciliation(agentId, result);
      return json(200, result);
    }),
  );

  router.add("GET", "/agent/reconciliations", asAgent(async (_r, agentId) => json(200, { reconciliations: repo.reconciliations(agentId).reverse() })));

  return {
    handler: router.handler(),
    settle: (transactionId, outcome, providerReference) => {
      const row = deps.db.prepare("SELECT agent_id FROM agent_transactions WHERE id = ?").get(transactionId) as { agent_id: string } | undefined;
      if (!row) return null;
      return repo.update(row.agent_id, (l) => settleAgentTransaction(l, transactionId, outcome, providerReference, now()), now());
    },
  };
}
