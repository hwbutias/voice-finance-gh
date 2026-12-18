/**
 * Smart automation endpoints:
 *
 *   GET    /automation/rules                 rules and recent executions
 *   POST   /automation/rules                 create a rule (always a draft)
 *   POST   /automation/rules/preview         what would happen, before saving or switching on
 *   PUT    /automation/rules/:id             edit (switches the rule off until approved again)
 *   POST   /automation/rules/:id/activate    the user approves: provider mandate, then active
 *   POST   /automation/rules/:id/pause | /resume
 *   DELETE /automation/rules/:id
 *   POST   /automation/pause-all             emergency stop
 *   POST   /automation/rules/:id/check       "Check now": the user states the balance their phone shows
 *                                            (for providers that report none, e.g. MTN); the rule runs on it
 *
 * "Money arrived" notices are not a user endpoint: they come from providers.
 * receiveIncoming() is for the provider-notification side (and the dev server).
 * Planned transfers are then sent by the sweep runner (sweeps.ts); each
 * execution shows the payment that carries it.
 *
 * Activation is a user action on this endpoint. The assistant (step 9) may
 * only create drafts; it must never call activate.
 *
 * A rule needs a per-transfer or daily limit before it can be switched on, so
 * the mandate the provider gives always has a ceiling.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  activateRule,
  addRule,
  createBalanceCapRule,
  deleteRule,
  evaluateBalanceCap,
  pauseAll,
  pauseRule,
  resumeRule,
  type AutomationRule,
  type AutomationState,
  type Execution,
  type IncomingEvent,
  type ProcessResult,
} from "../automation.js";
import { add, cedis, pesewas, ZERO, type Pesewas } from "../money.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import { AccountRepository, AutomationRepository, InsightsRepository, NotificationRepository, TransactionRepository, type Database, type SweepTransfer } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type ApiResponse, type Authenticate, type Handler } from "./http.js";

export type AutomationDeps = {
  db: Database;
  providers: Readonly<Record<string, FinancialProviderAdapter>>;
  authenticate: Authenticate;
  /** The fee a provider charges to move `amount` out of one of its accounts. */
  transferFee: (providerId: string, amount: Pesewas) => Pesewas;
  now?: () => Date;
  newId?: () => string;
  /** Send or prepare what the rules planned (the sweep runner). Needed by "Check now". */
  runSweeps?: (userId: string) => Promise<SweepTransfer[] | unknown[]>;
};

const minor = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const RuleBody = z.strictObject({
  name: z.string().trim().min(1).max(60),
  source_account_id: z.string().min(1).max(100),
  destination_account_id: z.string().min(1).max(100),
  max_balance_minor: minor,
  min_transfer_minor: minor.optional(),
  max_per_transfer_minor: positive.nullable().optional(),
  daily_limit_minor: positive.nullable().optional(),
  fee_handling: z.enum(["from_transfer", "from_source"]).optional(),
});
const PreviewBody = RuleBody.extend({
  scenarios: z.array(z.strictObject({ start_minor: minor, incoming_minor: positive })).max(5).optional(),
});
const ActivateBody = z.strictObject({ mandate_expires_at: z.iso.datetime() });
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);

/** A wallet's number in international format, from its provider reference ("233…" or "+233…"); null if it isn't one. */
export function walletPhone(providerAccountRef: string): string | null {
  const ref = providerAccountRef.trim();
  return /^\+\d{8,15}$/.test(ref) ? ref : /^\d{8,15}$/.test(ref) ? `+${ref}` : null;
}

/** The PRD's worked examples: (starting balance, money arriving). */
const DEFAULT_SCENARIOS = [
  { start_minor: cedis(0), incoming_minor: cedis(4_000) },
  { start_minor: cedis(600), incoming_minor: cedis(4_000) },
  { start_minor: cedis(200), incoming_minor: cedis(300) },
];

export function createAutomationApi(deps: AutomationDeps): { handler: Handler; receiveIncoming: (userId: string, event: IncomingEvent) => ProcessResult } {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `rule_${randomUUID()}`);
  const accounts = new AccountRepository(deps.db);
  const repo = new AutomationRepository(deps.db);
  const transactions = new TransactionRepository(deps.db);
  const signed = signedIn(deps.authenticate);

  const providerOf = (userId: string, accountId: string) => {
    const account = accounts.accountsOf(userId, now()).find((a) => a.id === accountId);
    return account ? { account, provider: deps.providers[account.providerId] } : null;
  };
  /** Fees for sweeps come from the source account's provider (accounts always exist: foreign keys). */
  const feeFor = (rule: AutomationRule) => (amount: Pesewas) => {
    const providerId = accountProvider(rule.sourceAccountId);
    if (!providerId) throw new Error(`No provider for account ${rule.sourceAccountId}`);
    return deps.transferFee(providerId, amount);
  };
  const notices = new NotificationRepository(deps.db);
  /** Money arrived, and what the rules decided about it. Each notifies once (dedupe keys). */
  const notifyIncoming = (userId: string, event: IncomingEvent, result: ProcessResult) => {
    const at = now();
    notices.add(userId, "money_received", { amount_minor: event.amount, account_name: notices.accountName(userId, event.accountId) }, `in:${event.eventId}`, at);
    notifyRules(userId, result);
  };
  /** What the rules decided: skipped or suspended rules notify once (dedupe keys). */
  const notifyRules = (userId: string, result: ProcessResult) => {
    const at = now();
    for (const e of result.executions) {
      const rule = result.state.rules.find((r) => r.id === e.ruleId);
      const facts = { rule_id: e.ruleId, rule_name: rule?.name ?? "", reason: e.reason };
      if (e.reason === "mandate_expired") notices.add(userId, "rule_suspended", facts, `exec:${e.id}`, at);
      else if (e.reason === "daily_limit_reached" || e.reason === "fee_exceeds_excess") notices.add(userId, "rule_skipped", facts, `exec:${e.id}`, at);
    }
  };
  const accountProvider = (accountId: string): string | undefined =>
    (deps.db.prepare("SELECT provider_id FROM financial_accounts WHERE id = ?").get(accountId) as { provider_id: string } | undefined)?.provider_id;

  const name = (userId: string, accountId: string) => accounts.allAccountsOf(userId, now()).find((a) => a.id === accountId)?.displayName ?? null;
  const ruleView = (userId: string, r: AutomationRule) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    status: r.status,
    source: { account_id: r.sourceAccountId, name: name(userId, r.sourceAccountId) },
    destination: { account_id: r.destinationAccountId, name: name(userId, r.destinationAccountId) },
    max_balance_minor: r.maxBalance,
    min_transfer_minor: r.minTransfer,
    max_per_transfer_minor: r.maxPerTransfer,
    daily_limit_minor: r.dailyLimit,
    fee_handling: r.feeHandling,
    mandate: r.mandateId ? { id: r.mandateId, expires_at: r.mandateExpiresAt } : null,
    /** "standing": a provider mandate sends each transfer; "each_time": the user approves every one. */
    approval: r.approval ?? "standing",
    /** When the rule's approval ends (the mandate's expiry, or the chosen end date). */
    ends_at: r.mandateExpiresAt,
  });
  /** A planned transfer's payment: its status, or why it wasn't sent. */
  const transferView = (t: SweepTransfer | undefined) => {
    if (!t) return null;
    const tx = t.transactionId ? transactions.get(t.transactionId)?.transaction : undefined;
    return { transaction_id: t.transactionId, status: tx?.status ?? null, reason: t.reason };
  };
  const executionView = (e: Execution, transfers: Map<string, SweepTransfer>) => ({
    id: e.id,
    rule_id: e.ruleId,
    event_id: e.eventId,
    at: e.at,
    status: e.status,
    amount_minor: e.amount,
    fee_minor: e.fee,
    reason: e.reason,
    transfer: e.status === "planned" ? transferView(transfers.get(e.id)) : null,
  });
  const stateView = (userId: string, s: AutomationState) => {
    const transfers = repo.transfers(userId);
    return {
      rules: s.rules.map((r) => ruleView(userId, r)),
      executions: s.executions.slice(-50).reverse().map((e) => executionView(e, transfers)),
    };
  };

  const toInput = (b: z.infer<typeof RuleBody>, id: string) => ({
    id,
    name: b.name,
    sourceAccountId: b.source_account_id,
    destinationAccountId: b.destination_account_id,
    maxBalance: pesewas(b.max_balance_minor),
    ...(b.min_transfer_minor === undefined ? {} : { minTransfer: pesewas(b.min_transfer_minor) }),
    ...(b.max_per_transfer_minor === undefined ? {} : { maxPerTransfer: b.max_per_transfer_minor === null ? null : pesewas(b.max_per_transfer_minor) }),
    ...(b.daily_limit_minor === undefined ? {} : { dailyLimit: b.daily_limit_minor === null ? null : pesewas(b.daily_limit_minor) }),
    ...(b.fee_handling === undefined ? {} : { feeHandling: b.fee_handling }),
  });

  /** Save a change made by the engine; map refusals to HTTP. */
  const save = (userId: string, change: Parameters<AutomationRepository["update"]>[1], status = 200): ApiResponse => {
    const result = repo.update(userId, change, now());
    if (!result.ok) {
      const code = result.error === "rule_not_found" ? 404 : result.error === "invalid_rule" ? 400 : result.error === "account_not_owned" ? 404 : 409;
      return problem(code, result.error, result.message);
    }
    return json(status, stateView(userId, result.value));
  };

  const revokeMandate = async (userId: string, rule: AutomationRule | undefined) => {
    if (!rule?.mandateId) return;
    await providerOf(userId, rule.sourceAccountId)?.provider?.revokeMandate(rule.mandateId);
  };

  const router = new Router();

  router.add("GET", "/automation/rules", signed(async (_r, _p, userId) => json(200, stateView(userId, repo.load(userId)))));

  // "Check now" (decision 9 in docs/DECISIONS-NEEDED.md): MTN sends no notice when money arrives
  // and no customer balance, so the user tells us the balance their phone shows. Nothing secret is
  // asked for. The rule decides on it as if a notice had come; any transfer still waits for the
  // user's confirmation and the provider's own prompt. No "money received" notice is sent.
  router.add(
    "POST",
    "/automation/rules/:id/check",
    signed(async (request, { id }, userId) => {
      const body = z.strictObject({ balance_minor: minor }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const rule = repo.load(userId).rules.find((r) => r.id === id);
      if (!rule) return problem(404, "rule_not_found", "No such rule.");
      if (rule.status !== "active") return problem(409, "rule_not_active", "Switch the rule on first.");
      const source = providerOf(userId, rule.sourceAccountId);
      if (!source?.provider) return problem(503, "provider_unavailable", "This account's provider is not available.");
      if ((await source.provider.getCapabilities()).capabilities.includes("balance")) {
        return problem(409, "balance_known", `${source.account.displayName} tells us its balance, so this rule runs by itself when money arrives.`);
      }
      if (!deps.runSweeps) return problem(503, "not_available", "Checking now isn't available on this server.");
      // One transfer at a time: a second check would prepare another for the same money.
      const waiting = deps.db
        .prepare(
          `SELECT t.transaction_id FROM automation_transfers t
             JOIN automation_executions e ON e.id = t.execution_id
             JOIN transactions x ON x.id = t.transaction_id
           WHERE t.user_id = ? AND e.rule_id = ? AND x.status IN ('awaiting_confirmation', 'awaiting_authentication')`,
        )
        .get(userId, rule.id) as { transaction_id: string } | undefined;
      if (waiting) {
        return json(409, { error: "transfer_waiting", message: "A transfer from this rule is already waiting for you. Approve it or call it off first.", transaction_id: waiting.transaction_id });
      }
      const event: IncomingEvent = { eventId: `CHECK-${randomUUID()}`, accountId: rule.sourceAccountId, amount: ZERO, balanceAfter: pesewas(body.data.balance_minor), at: now().toISOString() };
      const result = repo.processIncoming(userId, event, (amount, r) => feeFor(r)(amount), now());
      notifyRules(userId, result);
      const transfers = await deps.runSweeps(userId);
      return json(200, { executions: result.executions.filter((e) => e.ruleId === rule.id), transfers });
    }),
  );

  router.add(
    "POST",
    "/automation/rules",
    signed(async (request, _p, userId) => {
      const body = RuleBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const rule = createBalanceCapRule(toInput(body.data, newId()));
      if (!rule.ok) return problem(400, rule.error, rule.message);
      return save(userId, (s) => ({ ok: true, value: addRule(s, rule.value) }), 201);
    }),
  );

  router.add(
    "POST",
    "/automation/rules/preview",
    signed(async (request, _p, userId) => {
      const body = PreviewBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const { scenarios, ...fields } = body.data;
      const source = providerOf(userId, fields.source_account_id);
      if (!source || !providerOf(userId, fields.destination_account_id)) return problem(404, "account_not_found", "No such account.");
      const rule = createBalanceCapRule(toInput(fields, "preview"));
      if (!rule.ok) return problem(400, rule.error, rule.message);

      const fee = (amount: Pesewas) => deps.transferFee(source.account.providerId, amount);
      const decide = (balance: Pesewas) => {
        const d = evaluateBalanceCap(rule.value, balance, fee);
        return d.action === "transfer"
          ? { moves: true, amount_minor: d.amount, fee_minor: d.fee, keeps_minor: d.retained }
          : { moves: false, reason: d.reason, keeps_minor: d.retained };
      };
      const balance = await source.provider?.getBalance(source.account.providerAccountRef);
      return json(200, {
        now: balance?.ok ? { balance_minor: balance.value.available, ...decide(balance.value.available) } : null,
        scenarios: (scenarios ?? DEFAULT_SCENARIOS).map((s) => ({ ...s, ...decide(add(pesewas(s.start_minor), pesewas(s.incoming_minor))) })),
      });
    }),
  );

  router.add(
    "PUT",
    "/automation/rules/:id",
    signed(async (request, { id }, userId) => {
      const body = RuleBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const previous = repo.load(userId).rules.find((r) => r.id === id);
      if (!previous) return problem(404, "rule_not_found", "No such rule.");
      const rule = createBalanceCapRule(toInput(body.data, id!));
      if (!rule.ok) return problem(400, rule.error, rule.message);
      // The old mandate covered the old settings: the edited rule is a draft until approved again.
      const response = save(userId, (s) => ({ ok: true, value: addRule(s, rule.value) }));
      if (response.status === 200) await revokeMandate(userId, previous);
      return response;
    }),
  );

  router.add(
    "POST",
    "/automation/rules/:id/activate",
    signed(async (request, { id }, userId) => {
      const body = ActivateBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const rule = repo.load(userId).rules.find((r) => r.id === id);
      if (!rule) return problem(404, "rule_not_found", "No such rule.");
      if (rule.status !== "draft" && rule.status !== "suspended") {
        return problem(409, "not_allowed", `A ${rule.status} rule can't be switched on this way.`);
      }
      const ceiling = rule.maxPerTransfer ?? rule.dailyLimit;
      if (ceiling === null) {
        return problem(400, "limit_required", "Set a per-transfer or daily limit first, so the automatic-debit approval has a ceiling.");
      }
      if (Date.parse(body.data.mandate_expires_at) <= now().getTime()) return problem(400, "mandate_expired", "Choose an end date in the future.");

      const source = providerOf(userId, rule.sourceAccountId);
      if (!source?.provider) return problem(503, "provider_unavailable", "This account's provider is not available.");

      // No standing approvals at this provider (MTN MoMo here): "approve each time". Nothing is
      // created at the provider now; each transfer will wait for the user and the provider's prompt.
      const capabilities = await source.provider.getCapabilities();
      if (!capabilities.capabilities.includes("mandates")) {
        if (!capabilities.capabilities.includes("authorise")) {
          return problem(422, "unsupported_capability", "This provider doesn't support automatic transfers yet.");
        }
        const destination = providerOf(userId, rule.destinationAccountId);
        const phone = destination?.account.kind === "mobile_money" ? walletPhone(destination.account.providerAccountRef) : null;
        if (!phone) return problem(422, "destination_not_reachable", `${source.account.displayName} can only send to a mobile money wallet. Choose another account to move money to.`);
        // The source provider must be able to pay the destination (MTN only pays MTN wallets).
        const reachable = await source.provider.verifyRecipient({ phoneE164: phone });
        if (!reachable.ok) {
          return reachable.error === "provider_unavailable"
            ? problem(503, "provider_unavailable", reachable.message)
            : problem(422, "destination_not_reachable", `${source.account.displayName} can't send to ${destination!.account.displayName}. Choose another account to move money to.`);
        }
        return save(userId, (s) => activateRule(s, id!, { actor: "user", mandateId: null, mandateExpiresAt: body.data.mandate_expires_at, now: now() }));
      }

      const mandate = await source.provider.createMandate({
        sourceAccountId: source.account.providerAccountRef,
        maxAmountPerDebit: ceiling,
        expiresAt: body.data.mandate_expires_at,
      });
      if (!mandate.ok) {
        const code = mandate.error === "unsupported_capability" ? 422 : mandate.error === "provider_unavailable" ? 503 : 502;
        return problem(code, mandate.error, mandate.error === "unsupported_capability" ? "This provider doesn't support automatic transfers yet." : mandate.message);
      }
      const response = save(userId, (s) =>
        activateRule(s, id!, { actor: "user", mandateId: mandate.value.mandateId, mandateExpiresAt: body.data.mandate_expires_at, now: now() }),
      );
      if (response.status !== 200) await source.provider.revokeMandate(mandate.value.mandateId); // don't leave an unused mandate
      return response;
    }),
  );

  router.add(
    "POST",
    "/automation/rules/:id/pause",
    signed(async (r, { id }, userId) => (EmptyBody.safeParse(r.body).success ? save(userId, (s) => pauseRule(s, id!)) : problem(400, "invalid_request", "This request takes no body."))),
  );
  router.add(
    "POST",
    "/automation/rules/:id/resume",
    signed(async (r, { id }, userId) => (EmptyBody.safeParse(r.body).success ? save(userId, (s) => resumeRule(s, id!, now())) : problem(400, "invalid_request", "This request takes no body."))),
  );
  router.add(
    "DELETE",
    "/automation/rules/:id",
    signed(async (_r, { id }, userId) => {
      const previous = repo.load(userId).rules.find((r) => r.id === id);
      const response = save(userId, (s) => deleteRule(s, id!));
      if (response.status === 200) await revokeMandate(userId, previous);
      return response;
    }),
  );
  router.add(
    "POST",
    "/automation/pause-all",
    signed(async (_r, _p, userId) => save(userId, (s) => ({ ok: true, value: pauseAll(s) }))),
  );

  return {
    handler: router.handler(),
    receiveIncoming: (userId, event) => {
      const result = repo.processIncoming(userId, event, (amount, rule) => feeFor(rule)(amount), now());
      if (!result.duplicate) {
        notifyIncoming(userId, event, result);
        // Kept as a statement line, so Insights can count money received (INS-001).
        const account = accounts.allAccountsOf(userId, now()).find((a) => a.id === event.accountId);
        if (account) {
          new InsightsRepository(deps.db).addLine(
            userId,
            {
              id: event.eventId,
              at: event.at,
              direction: "in",
              amount: event.amount,
              fee: ZERO,
              accountId: account.id,
              accountName: account.displayName,
              // Providers' notices here don't name the sender.
              counterparty: null,
              kind: "received",
              billCategory: null,
              status: "done",
              suggested: null,
              demo: false,
            },
            "incoming",
          );
        }
      }
      return result;
    },
  };
}
