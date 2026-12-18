/**
 * Payment endpoints (PRD §24 API sketch):
 *
 *   GET  /accounts                      accounts you can pay from now, and the default (management: accounts.ts)
 *   GET  /balances                      each account's balance from its provider, and the total
 *   POST /recipients/verify             the name and network registered to a number (before choosing)
 *   POST /recipients/verify-bank        the account holder's name for a bank account (REC-07)
 *   POST /transactions/prepare           verify recipient, get the fee, ask the user to confirm
 *   POST /transactions/:id/change        change amount or recipient (needs a fresh confirmation)
 *   POST /transactions/:id/confirm       the user confirms exactly what they saw
 *   POST /transactions/:id/authorise     start the provider's own approval prompt
 *   POST /transactions/:id/submit        submit once the provider says the user approved
 *   POST /transactions/:id/cancel
 *   GET  /transactions, /transactions/:id, /transactions/:id/status
 *   GET  /transactions/:id/receipt       the receipt of a successful payment (issued once, never changed)
 *   POST /transactions/:id/report        report a problem (e.g. the agent didn't give the cash); returns a case number
 *   POST /transactions/check-in-flight   after the app was closed: ask providers about unfinished payments
 *   POST /bills/prepare                  a bill, airtime or data payment (then confirm/authorise/submit as above)
 *   GET  /cash/agents?network=           authorised agents near you (CASH-05, DEMO list)
 *   POST /cash/agents/verify             is this an authorised agent? (CASH-02)
 *   POST /cash/prepare                   cash-out or cash-in with an agent (CASH-001); cash-out then
 *                                        confirm/authorise/submit as above; a cash-in is sent by the agent
 *
 * Safety:
 *  - Every request needs a signed-in user; another user's data reads as "not found".
 *  - The server never decides the user approved: it asks the provider to
 *    submit, and the provider refuses until the user approved on its prompt.
 *  - Confirm must repeat the amount and fee the user saw; if anything changed
 *    since, it is refused.
 *  - Prepare needs an Idempotency-Key, so a retried request can't create a
 *    second payment; submitting twice never debits twice.
 *  - Responses never include full phone or account numbers, and no endpoint
 *    accepts a PIN, password or OTP (unknown fields are rejected).
 *  - FRAUD-001: while sending is paused (by the user, or automatically after
 *    three declined approvals in half an hour), nothing can be prepared,
 *    confirmed or approved: 423 sending_paused, with when it ends.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createTransaction,
  isSafeToRetry,
  type TransactionEvent,
  type TransactionStatus,
} from "../lifecycle.js";
import { add, pesewas, type Pesewas } from "../money.js";
import { summarizeBalances, type AccountBalance } from "../balances.js";
import { compareRoutes, type RouteInput } from "../routing.js";
import { assessPayment, AUTO_PAUSE_MINUTES, pastStatus, SCAM_PATTERNS, shouldAutoPause, type PastPayment, type RiskHints, type ScamPattern } from "../risk.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";
import { bankRecipientId, checkAccountNumber, findBank, maskAccount, parseBankRecipient } from "../banks.js";
import { agentsFor, cashRecipientId, checkCash, customerReference, findAgent, NETWORK_NAMES, parseCashRecipient, verifyAgent, type CashNetwork } from "../cash.js";
import { buildReceipt, receiptNumber, type Receipt } from "../receipts.js";
import { billAmount, billRecipientId, demoToken, findBiller, lookupBill, parseBillRecipient } from "../billers.js";
import type { FinancialProviderAdapter, ProviderError, TransactionRequest } from "../provider/types.js";
import { sessionIdOf } from "./auth.js";
import { AccountRepository, NotificationRepository, PauseRepository, ReviewRepository, RiskRepository, SecurityRepository, TransactionRepository, type AccountRecord, type Database, type ProviderContext, type RepoResult, type Stored } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type ApiRequest, type ApiResponse, type Authenticate, type Handler } from "./http.js";

export type PaymentsDeps = {
  db: Database;
  /** Provider adapters by provider ID (the account's providerId). */
  providers: Readonly<Record<string, FinancialProviderAdapter>>;
  /** Returns the signed-in user's ID, or null. Real sign-in is not decided yet (PRD: identity provider). */
  authenticate: Authenticate;
  now?: () => Date;
  newId?: () => string;
};

const IN_FLIGHT: readonly TransactionStatus[] = ["submitted", "processing", "pending", "unknown"];
const SUBMITTED_OR_LATER: readonly TransactionStatus[] = [...IN_FLIGHT, "successful", "failed", "reversed", "disputed"];

const amountMinor = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const BankBody = z.strictObject({ bank_code: z.string().min(1).max(20), account_number: z.string().min(1).max(30) });
/** FRAUD-001: what only the device knows (a scam pattern in the user's words, a name that differed). Codes only, never the words. */
const RiskHintsBody = z.strictObject({ scam: z.enum(SCAM_PATTERNS).nullable(), name_mismatch: z.boolean() });
const PrepareBody = z
  .strictObject({
    source_account_id: z.string().min(1).max(100),
    recipient_phone: z.string().min(1).max(30).optional(),
    recipient_bank: BankBody.optional(),
    amount_minor: amountMinor,
    risk_hints: RiskHintsBody.optional(),
    /** The user's reference ("Buy food"). Plain words only: never a PIN or code (no long runs of digits). */
    note: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N} .,'&()\-]+$/u)
      .refine((n) => !/\d{4,}/.test(n), "A reference can't contain a long number.")
      .optional(),
  })
  .refine((b) => (b.recipient_phone === undefined) !== (b.recipient_bank === undefined), "Send recipient_phone or recipient_bank (one of them).");
const RoutesBody = z
  .strictObject({ recipient_phone: z.string().min(1).max(30).optional(), recipient_bank: BankBody.optional(), amount_minor: amountMinor })
  .refine((b) => (b.recipient_phone === undefined) !== (b.recipient_bank === undefined), "Send recipient_phone or recipient_bank (one of them).");
const VerifyBankBody = z.strictObject({ source_account_id: z.string().min(1).max(100), bank_code: z.string().min(1).max(20), account_number: z.string().min(1).max(30) });
const ChangeBody = z
  .strictObject({ amount_minor: amountMinor.optional(), recipient_phone: z.string().min(1).max(30).optional() })
  .refine((b) => b.amount_minor !== undefined || b.recipient_phone !== undefined, "Send amount_minor or recipient_phone.");
const ConfirmBody = z.strictObject({
  amount_minor: amountMinor,
  fee_minor: z.number().int().min(0),
  /** FRAUD-001: the user ticked "I've checked" on a high-risk warning. */
  risk_acknowledged: z.boolean().optional(),
});
const ReportScamBody = z.strictObject({ reason: z.enum(["scam_warning", "pressured", "unknown_person", "other"]) });
const VerifyBody = z.strictObject({ source_account_id: z.string().min(1).max(100), phone: z.string().min(1).max(30) });
const CashBody = z.strictObject({
  kind: z.enum(["cash_out", "cash_in"]),
  account_id: z.string().min(1).max(100),
  agent_code: z.string().min(1).max(20),
  amount_minor: amountMinor,
});
const ReportBody = z.strictObject({
  reason: z.enum(["cash_not_given", "money_not_arrived", "charged_but_failed", "wrong_amount", "other"]),
  note: z.string().trim().max(300).optional(),
});
const AgentCodeBody = z.strictObject({ agent_code: z.string().min(1).max(20) });
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);
const BillFields = {
  biller_id: z.string().min(1).max(50).optional(),
  reference: z.string().min(1).max(30).optional(),
  saved_biller_id: z.string().min(1).max(100).optional(),
  amount_minor: amountMinor.optional(),
  bundle_id: z.string().min(1).max(50).optional(),
};
type BillFieldsIn = { biller_id?: string | undefined; reference?: string | undefined; saved_biller_id?: string | undefined; amount_minor?: number | undefined; bundle_id?: string | undefined };
const billChecks = <T extends z.ZodType<BillFieldsIn>>(schema: T) =>
  schema
    .refine((b) => (b.saved_biller_id !== undefined) !== (b.biller_id !== undefined && b.reference !== undefined), "Send saved_biller_id, or biller_id and reference.")
    .refine((b) => (b.amount_minor === undefined) !== (b.bundle_id === undefined), "Send amount_minor or bundle_id.");
const BillPrepareBody = billChecks(z.strictObject({ source_account_id: z.string().min(1).max(100), ...BillFields }));
/** ROUTE-001 for a bill: the same, without an account (every account is compared). */
const BillRoutesBody = billChecks(z.strictObject(BillFields));

export type PaymentsApi = Handler & {
  /**
   * Server side (live.ts): finish payments whose provider approval is pending, without waiting
   * for the app. `transactionId` checks one now (a provider callback hinted it changed);
   * otherwise every payment waiting between `olderThanMs` and `notOlderThanMs`. Only asks the
   * provider; the provider's status check decides, and nothing is ever sent twice.
   */
  reconcileApprovals(options: { transactionId?: string; olderThanMs?: number; notOlderThanMs?: number }): Promise<{ checked: number; results: Array<{ id: string; status: string }> }>;
};

export function createPaymentsApi(deps: PaymentsDeps): PaymentsApi {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `tx_${randomUUID()}`);
  const accounts = new AccountRepository(deps.db);
  const transactions = new TransactionRepository(deps.db);
  const risks = new RiskRepository(deps.db);
  const pauses = new PauseRepository(deps.db);
  const security = new SecurityRepository(deps.db);

  // ---- helpers ------------------------------------------------------------------

  const signed = signedIn(deps.authenticate);
  /**
   * Security review: one provider call per payment at a time. Two taps (or a retry while the
   * first is still waiting) must never send the payment twice or start two provider prompts.
   * Providers are also asked to treat a repeated submit as the same payment (see provider/types.ts).
   */
  const busy = new Set<string>();
  const oneAtATime = (id: string, run: () => Promise<ApiResponse>): Promise<ApiResponse> => {
    if (busy.has(id)) return Promise.resolve(problem(409, "in_progress", "This payment is already being sent. Check its status in a moment; nothing was sent twice."));
    busy.add(id);
    return run().finally(() => busy.delete(id));
  };

  const withUser = (handle: (request: ApiRequest, params: Record<string, string>, ctx: { userId: string }) => Promise<ApiResponse>) =>
    signed((request, params, userId) => handle(request, params, { userId }));

  const ownAccount = (userId: string, accountId: string): AccountRecord | undefined =>
    accounts.accountsOf(userId, now()).find((a) => a.id === accountId);

  /** The user's own transaction, or null (another user's reads as not found). */
  const ownTransaction = (userId: string, id: string): Stored | null => {
    const stored = transactions.get(id);
    return stored && stored.userId === userId ? stored : null;
  };

  const view = (stored: Stored, extra: Record<string, unknown> = {}) => {
    const base = paymentView(stored, extra);
    const receipt = receiptOf(stored);
    const risk = risks.get(stored.transaction.id);
    return {
      ...base,
      receipt: receipt ? { number: receipt.number, issued_at: receipt.issued_at } : null,
      note: transactions.noteOf(stored.transaction.id),
      risk: risk ? { level: risk.level, signals: risk.signals, acknowledged: risk.acknowledgedAt !== null } : null,
    };
  };

  /**
   * FRAUD-001: check a person or bank transfer against the user's own history,
   * and keep the check as a record. Hints carry over from the last check (a
   * changed amount keeps a scam warning).
   */
  const assess = (userId: string, stored: Stored, hints: RiskHints | null, request: ApiRequest) => {
    const tx = stored.transaction;
    const previous = risks.get(tx.id);
    const carried: RiskHints = hints ?? {
      scam: (previous?.signals.find((x) => x.code === "scam_words") as { pattern: ScamPattern } | undefined)?.pattern ?? null,
      nameMismatch: previous?.signals.some((x) => x.code === "name_mismatch") ?? false,
    };
    const history: PastPayment[] = transactions
      .listByUser(userId, 500)
      .filter((p) => p.transaction.id !== tx.id && !parseBillRecipient(p.transaction.details.recipientId) && !parseCashRecipient(p.transaction.details.recipientId))
      .map((p) => ({ recipientId: p.transaction.details.recipientId, amount: p.transaction.details.amount, at: p.createdAt, status: pastStatus(p.transaction.status) }));
    const signs = security.context(userId, sessionIdOf(deps.db, request), now());
    risks.record(userId, tx.id, assessPayment({ recipientId: tx.details.recipientId, amount: tx.details.amount, now: now(), history, hints: carried, security: signs }), now());
  };

  /**
   * FRAUD-001: several declined approvals in a short time may mean someone is
   * trying payments without the PIN. Pause sending for a while, tell the user,
   * and flag it for review (PauseRepository does).
   */
  const pauseAfterDeclines = (userId: string) => {
    const at = now();
    if (!shouldAutoPause(security.recentDeclines(userId, at)) || pauses.active(userId, at)?.kind === "automatic") return;
    const endsAt = new Date(at.getTime() + AUTO_PAUSE_MINUTES * 60_000).toISOString();
    const pause = pauses.start(userId, { kind: "automatic", reason: "repeated_declines", endsAt }, at);
    new NotificationRepository(deps.db).add(userId, "security_paused", { reason: "repeated_declines", ends_at: endsAt }, `pause:${pause.id}`, at);
  };

  /**
   * After the provider's approval: ask the provider (its status check decides) and record the
   * result. Used by the app's submit and by the server itself (reconcileApprovals), so an
   * approved payment is finished even if the app was closed. Never sends twice.
   */
  const submitApproved = async (stored: Stored, userId: string): Promise<ApiResponse> => {
    const id = stored.transaction.id;
    // Already submitted (or finished): report it, never send again.
    if (SUBMITTED_OR_LATER.includes(stored.transaction.status)) return json(200, view(stored));
    const context = transactions.getContext(id);
    if (stored.transaction.status !== "awaiting_authentication" || !context?.authorisationId) {
      return problem(409, "event_not_allowed", "Start the provider approval first.");
    }
    const provider = deps.providers[context.providerId];
    if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");

    const result = await provider.submitTransaction(id, context.authorisationId);
    if (!result.ok) {
      if (result.error === "authorisation_not_approved") {
        return json(202, view(stored, { waiting_for_approval: true }));
      }
      if (result.error === "authorisation_declined") {
        const declined = apply(id, { type: "authorisation_declined" });
        if (declined.ok) pauseAfterDeclines(userId);
        return declined.ok ? json(200, view(declined.value)) : fromRepo(declined);
      }
      return providerProblem(result.error, result.message, stored);
    }

    const at = now().toISOString();
    transactions.recordCallback(id, { providerReference: result.value.providerReference, status: result.value.status, channel: "submit_response", receivedAt: at });
    let latest: RepoResult<Stored> = apply(id, { type: "authorisation_approved", authorisationReference: context.authorisationId });
    if (latest.ok) latest = apply(id, { type: "submitted", providerReference: result.value.providerReference });
    if (latest.ok) latest = apply(id, { type: "provider_status", status: result.value.status, providerReference: result.value.providerReference });
    if (!latest.ok) {
      // Another request recorded the submission first; report what is stored.
      const current = transactions.get(id);
      return current ? json(200, view(current)) : fromRepo(latest);
    }
    return json(200, view(latest.value));
  };

  /** FRAUD-001: refuse while sending is paused, saying who paused it and until when. */
  const pausedProblem = (userId: string): ApiResponse | null => {
    const pause = pauses.active(userId, now());
    if (!pause) return null;
    return problem(
      423,
      "sending_paused",
      pause.kind === "self" ? "You paused sending money. Turn it back on in Safety first." : "Sending is paused for a short while after several declined approvals.",
      { pause: { id: pause.id, kind: pause.kind, reason: pause.reason, started_at: pause.startedAt, ends_at: pause.endsAt } },
    );
  };

  /**
   * The payment's receipt: issued the first time it is seen as successful
   * (whichever route found out: submit, a status check, a callback), then
   * returned unchanged. null until the provider confirms success.
   */
  const receiptOf = (stored: Stored): Receipt | null => {
    const tx = stored.transaction;
    if (tx.status !== "successful") return null;
    const existing = deps.db.prepare("SELECT body FROM transaction_receipts WHERE transaction_id = ?").get(tx.id) as { body: string } | undefined;
    if (existing) return JSON.parse(existing.body) as Receipt;
    const v = paymentView(stored);
    const at = now().toISOString();
    const sequence = ((deps.db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM transaction_receipts").get() as { n: number }).n ?? 0) + 1;
    const receipt = buildReceipt(
      {
        transaction_id: tx.id,
        amount_minor: tx.details.amount,
        fee_minor: tx.details.fee ?? 0,
        from: v.source ? { name: v.source.name, masked: v.source.masked } : null,
        to: {
          name: v.cash?.agent_name ?? v.recipient.name,
          masked: v.bank?.account_masked ?? v.bill?.reference_masked ?? v.recipient.phone_masked,
          via: v.bill?.biller_name ?? v.bank?.bank_name ?? v.recipient.network,
        },
        bill: v.bill ? { biller_name: v.bill.biller_name, reference_masked: v.bill.reference_masked, bundle_label: v.bill.bundle?.label ?? null, token: v.bill.token?.value ?? null } : null,
        provider_reference: tx.providerReference,
        cash: v.cash ? { kind: v.cash.kind, agent_code: v.cash.agent_code, agent_name: v.cash.agent_name, agent_area: v.cash.agent_area, customer_reference: v.cash.customer_reference } : null,
        completed_at: [...tx.history].reverse().find((h) => h.to === "successful")?.at ?? at,
        bank: v.bank !== undefined,
      },
      receiptNumber(sequence, at),
      at,
    );
    deps.db
      .prepare("INSERT OR IGNORE INTO transaction_receipts (seq, number, transaction_id, user_id, issued_at, body) VALUES (?, ?, ?, ?, ?, ?)")
      .run(sequence, receipt.number, tx.id, stored.userId, at, JSON.stringify(receipt));
    const saved = deps.db.prepare("SELECT body FROM transaction_receipts WHERE transaction_id = ?").get(tx.id) as { body: string };
    return JSON.parse(saved.body) as Receipt;
  };

  const paymentView = (stored: Stored, extra: Record<string, unknown> = {}) => {
    const tx = stored.transaction;
    const context = transactions.getContext(tx.id);
    // Disconnected accounts still name where an old payment came from.
    const account = accounts.allAccountsOf(stored.userId, now()).find((a) => a.id === tx.details.sourceAccountId);
    const phone = normalizeGhanaPhone(tx.details.recipientId);
    const bank = parseBankRecipient(tx.details.recipientId);
    return {
      ...(billView(stored, context) ?? {}),
      ...(bank ? { bank: { bank_code: bank.bankCode, bank_name: findBank(bank.bankCode)?.name ?? null, account_masked: maskAccount(bank.accountNumber) } } : {}),
      ...cashView(stored),
      ...automaticView(tx.id),
      id: tx.id,
      status: tx.status,
      currency: "GHS",
      amount_minor: tx.details.amount,
      fee_minor: tx.details.fee,
      total_minor: tx.details.fee === null ? null : add(tx.details.amount, tx.details.fee),
      source: account ? { account_id: account.id, name: account.displayName, masked: account.identifierMasked } : null,
      recipient: {
        name: context?.recipientName ?? null,
        network: context?.recipientNetwork ?? null,
        phone_masked: phone.ok ? maskPhone(phone.phone) : null,
      },
      confirmed: tx.confirmedDetails !== null,
      provider_reference: tx.providerReference,
      retry_safe: isSafeToRetry(tx),
      next_step: nextStep(tx.status, context),
      history: tx.history,
      created_at: stored.createdAt,
      updated_at: stored.updatedAt,
      ...extra,
    };
  };

  /** A transfer made by one of the user's rules: which rule, and whether the user approves each one. */
  const automaticView = (transactionId: string) => {
    const row = deps.db
      .prepare(
        `SELECT r.name AS rule_name, r.approval AS approval FROM automation_transfers t
           JOIN automation_executions e ON e.id = t.execution_id
           JOIN automation_rules r ON r.id = e.rule_id
         WHERE t.transaction_id = ?`,
      )
      .get(transactionId) as { rule_name: string; approval: "standing" | "each_time" } | undefined;
    return row ? { automatic: { rule_name: row.rule_name, approval: row.approval } } : {};
  };

  /** Cash with an agent: who, where, the references to quote, and whether cash may change hands yet. */
  const cashView = (stored: Stored) => {
    const cash = parseCashRecipient(stored.transaction.details.recipientId);
    const agent = cash ? findAgent(cash.agentCode) : null;
    if (!cash || !agent) return {};
    const done = stored.transaction.status === "successful";
    return {
      cash: {
        kind: cash.kind,
        agent_code: agent.code,
        agent_name: agent.name,
        agent_area: agent.area,
        customer_reference: customerReference(cash.kind, stored.transaction.id),
        // "Agent releases physical cash only after provider confirmation."
        release_cash: cash.kind === "cash_out" && done,
        deposit_received: cash.kind === "cash_in" && done,
        demo: true,
      },
    };
  };

  /** For bills: which biller, the masked reference, and (prepaid, once paid) the DEMO token. */
  const billView = (stored: Stored, context: ProviderContext | null) => {
    const bill = parseBillRecipient(stored.transaction.details.recipientId);
    const biller = bill ? findBiller(bill.billerId) : null;
    if (!bill || !biller) return null;
    const looked = lookupBill(bill.billerId, bill.reference);
    const bundle = biller.bundles?.find((x) => x.price === stored.transaction.details.amount) ?? null;
    return {
      bill: {
        biller_id: biller.id,
        biller_name: biller.name,
        category: biller.category,
        kind: biller.kind,
        reference_masked: looked.ok ? looked.value.referenceMasked : null,
        customer_name: context?.recipientName ?? null,
        bundle: bundle ? { id: bundle.id, label: bundle.label } : null,
        // A real token comes from the biller; this one is a labelled stand-in.
        token: biller.kind === "prepaid" && stored.transaction.status === "successful" ? { value: demoToken(stored.transaction.id), demo: true } : null,
        demo: true,
      },
    };
  };

  const fromRepo = (result: Extract<RepoResult<unknown>, { ok: false }>): ApiResponse => {
    const status = result.error === "not_found" ? 404 : 409;
    return problem(status, result.error, result.message);
  };

  const providerProblem = (error: ProviderError, message: string, stored?: Stored): ApiResponse => {
    const status =
      error === "provider_unavailable" ? 503 : error === "recipient_not_found" || error === "insufficient_funds" || error === "over_limit" ? 422 : error === "quote_expired" ? 409 : 502;
    return problem(status, error, message, stored ? { transaction: view(stored) } : {});
  };

  /** Apply one event, or return the API error. */
  const apply = (id: string, event: TransactionEvent): RepoResult<Stored> => transactions.apply(id, event, now());

  /**
   * From draft: verify the recipient with the provider, get the fee, then ask
   * the user to confirm. On a provider refusal the payment goes back to draft
   * (nothing was sent) so the user can fix it and try again.
   */
  const prepareWithProvider = async (stored: Stored, account: AccountRecord): Promise<ApiResponse> => {
    const provider = deps.providers[account.providerId];
    if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");
    const tx = stored.transaction;

    const validating = apply(tx.id, { type: "start_validation" });
    if (!validating.ok) return fromRepo(validating);

    const backToDraft = (reason: string) => {
      const r = apply(tx.id, { type: "validation_failed", reason });
      return r.ok ? r.value : validating.value;
    };

    // A bill is checked with the biller (BILL-03); a transfer with the provider's register of names.
    const bill = parseBillRecipient(tx.details.recipientId);
    const bank = parseBankRecipient(tx.details.recipientId);
    const cash = parseCashRecipient(tx.details.recipientId);
    let payee: { name: string | null; network: string };
    if (cash) {
      const checked = checkCash({ kind: cash.kind, agentCode: cash.agentCode, providerId: account.providerId, amount: tx.details.amount });
      if (!checked.ok) {
        backToDraft(checked.error);
        return problem(422, checked.error, checked.message);
      }
      payee = { name: checked.value.agent.name, network: NETWORK_NAMES[checked.value.network] };
      if (cash.kind === "cash_in") {
        // Nothing leaves the user's wallet: the agent sends it from their float. No fee to the user in this demo.
        const verifiedIn = apply(tx.id, { type: "recipient_verified" });
        if (!verifiedIn.ok) return fromRepo(verifiedIn);
        transactions.setContext(tx.id, { providerId: account.providerId, recipientName: payee.name, recipientNetwork: payee.network, quoteId: null, quoteExpiresAt: null, authorisationId: null }, now());
        const feeIn = apply(tx.id, { type: "fee_quoted", fee: pesewas(0) });
        if (!feeIn.ok) return fromRepo(feeIn);
        const askingIn = apply(tx.id, { type: "request_confirmation" });
        return askingIn.ok ? json(200, view(askingIn.value)) : fromRepo(askingIn);
      }
    } else if (bank) {
      // REC-07: the bank (through the provider) names the account holder before anything is sent.
      const found = await provider.verifyBankAccount(bank);
      if (!found.ok) return providerProblem(found.error, found.message, backToDraft(found.error));
      payee = { name: found.value.accountName, network: found.value.bankName };
    } else if (bill) {
      const looked = lookupBill(bill.billerId, bill.reference);
      if (!looked.ok) {
        backToDraft(looked.error);
        return problem(422, looked.error, looked.message);
      }
      payee = { name: looked.value.customerName, network: findBiller(bill.billerId)!.name };
    } else {
      const recipient = await provider.verifyRecipient({ phoneE164: tx.details.recipientId });
      if (!recipient.ok) return providerProblem(recipient.error, recipient.message, backToDraft(recipient.error));
      payee = { name: recipient.value.registeredName, network: recipient.value.network };
    }

    const verified = apply(tx.id, { type: "recipient_verified" });
    if (!verified.ok) return fromRepo(verified);
    const note = transactions.noteOf(tx.id);

    const quote = await provider.quoteTransaction({
      transactionId: tx.id,
      sourceAccountId: account.providerAccountRef,
      amount: tx.details.amount,
      recipientPhoneE164: bill || bank || cash ? "" : tx.details.recipientId,
      ...(bill ? { biller: bill } : {}),
      ...(cash ? { cashAgent: { agentCode: cash.agentCode } } : {}),
      ...(bank ? { bankAccount: bank } : {}),
      ...(note ? { note } : {}),
    });
    const base: ProviderContext = {
      providerId: account.providerId,
      recipientName: payee.name,
      recipientNetwork: payee.network,
      quoteId: null,
      quoteExpiresAt: null,
      authorisationId: null,
    };
    if (!quote.ok) {
      transactions.setContext(tx.id, base, now());
      // Nothing was sent. The payment stays "recipient_verified" until the user changes the details.
      return providerProblem(quote.error, quote.message, verified.value);
    }
    transactions.setContext(tx.id, { ...base, quoteId: quote.value.quoteId, quoteExpiresAt: quote.value.expiresAt }, now());

    const fee = apply(tx.id, { type: "fee_quoted", fee: quote.value.fee });
    if (!fee.ok) return fromRepo(fee);
    const asking = apply(tx.id, { type: "request_confirmation" });
    if (!asking.ok) return fromRepo(asking);
    return json(200, view(asking.value));
  };

  /** The biller, checked reference and amount of a bill (typed or saved). */
  const resolveBill = (
    userId: string,
    data: BillFieldsIn,
  ): { ok: true; billerId: string; reference: string; amount: Pesewas } | { ok: false; response: ApiResponse } => {
    let billerId = data.biller_id;
    let typed = data.reference;
    if (data.saved_biller_id !== undefined) {
      const saved = deps.db.prepare("SELECT biller_id, reference FROM saved_billers WHERE id = ? AND user_id = ?").get(data.saved_biller_id, userId) as
        | { biller_id: string; reference: string }
        | undefined;
      if (!saved) return { ok: false, response: problem(404, "saved_biller_not_found", "No such saved biller.") };
      billerId = saved.biller_id;
      typed = saved.reference;
    }
    const biller = findBiller(billerId!);
    if (!biller) return { ok: false, response: problem(404, "unknown_biller", "That biller isn't available.") };
    const looked = lookupBill(biller.id, typed!);
    if (!looked.ok) return { ok: false, response: problem(looked.error === "invalid_reference" ? 400 : 422, looked.error, looked.message) };
    const amountInput: { amount?: Pesewas; bundleId?: string } = {};
    if (data.amount_minor !== undefined) amountInput.amount = pesewas(data.amount_minor);
    if (data.bundle_id !== undefined) amountInput.bundleId = data.bundle_id;
    const amount = billAmount(biller, amountInput);
    if (!amount.ok) return { ok: false, response: problem(422, amount.error, amount.message) };
    return { ok: true, billerId: biller.id, reference: looked.value.reference, amount: amount.amount };
  };

  /** ROUTE-001: every linked account's provider quotes the payment (read-only); best first. */
  const routesFor = async (userId: string, amount: Pesewas, payee: Omit<TransactionRequest, "transactionId" | "sourceAccountId" | "amount">) => {
    const defaultId = accounts.defaultAccountOf(userId);
    const inputs = await Promise.all(
      accounts.accountsOf(userId, now()).map(async (a): Promise<RouteInput> => {
        const provider = deps.providers[a.providerId];
        const base = { accountId: a.id, name: a.displayName, isDefault: a.id === defaultId };
        if (!provider) return { ...base, available: null, quote: { ok: false, error: "provider_unavailable" } };
        const [balance, quote] = await Promise.all([
          provider.getBalance(a.providerAccountRef),
          provider.quoteTransaction({ transactionId: `ROUTE-CHECK-${randomUUID()}`, sourceAccountId: a.providerAccountRef, amount, ...payee }),
        ]);
        return {
          ...base,
          available: balance.ok ? balance.value.available : null,
          quote: quote.ok ? { ok: true, fee: quote.value.fee, arrival: quote.value.arrival ?? null } : { ok: false, error: quote.error },
        };
      }),
    );
    return json(200, {
      routes: compareRoutes(inputs, amount).map((r) => ({
        account_id: r.accountId,
        name: r.name,
        available_minor: r.available,
        fee_minor: r.fee,
        total_minor: r.total,
        arrival: r.arrival,
        status: r.status,
        is_default: r.isDefault,
        recommended: r.recommended,
      })),
    });
  };

  // ---- routes -------------------------------------------------------------------

  const router = new Router();

  router.add(
    "GET",
    "/accounts",
    withUser(async (_r, _p, { userId }) =>
      json(200, {
        accounts: accounts.accountsOf(userId, now()).map((a) => ({ id: a.id, name: a.displayName, kind: a.kind, provider_id: a.providerId, masked: a.identifierMasked })),
        // Pay from this one when the user doesn't say (PRD ACC-04); null means "ask".
        default_account_id: accounts.defaultAccountOf(userId),
      }),
    ),
  );

  // An account whose provider doesn't answer is shown as unavailable, and the total says it is partial.
  router.add(
    "GET",
    "/balances",
    withUser(async (_r, _p, { userId }) => {
      const balances: AccountBalance[] = await Promise.all(
        accounts.accountsOf(userId, now()).map(async (a): Promise<AccountBalance> => {
          const result = await deps.providers[a.providerId]?.getBalance(a.providerAccountRef);
          return result?.ok
            ? { accountId: a.id, displayName: a.displayName, status: "available", balance: result.value.available, asOf: result.value.asOf }
            : { accountId: a.id, displayName: a.displayName, status: "unavailable", reason: result ? result.error : "provider_unavailable" };
        }),
      );
      const summary = summarizeBalances(balances);
      return json(200, {
        accounts: balances.map((b) =>
          b.status === "available"
            ? { account_id: b.accountId, name: b.displayName, status: b.status, available_minor: b.balance, as_of: b.asOf }
            : { account_id: b.accountId, name: b.displayName, status: b.status, reason: b.reason },
        ),
        total_minor: summary.total,
        complete: summary.complete,
        unavailable: summary.unavailable,
        as_of: summary.asOf,
      });
    }),
  );

  // Note for production: this reveals registered names, so it needs rate limiting (as provider apps do).
  router.add(
    "POST",
    "/recipients/verify",
    withUser(async (request, _p, { userId }) => {
      const body = VerifyBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const account = ownAccount(userId, body.data.source_account_id);
      if (!account) return problem(404, "account_not_found", "No such account.");
      const phone = normalizeGhanaPhone(body.data.phone);
      if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.", { reason: phone.error });
      const provider = deps.providers[account.providerId];
      if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");
      const found = await provider.verifyRecipient({ phoneE164: phone.phone.e164 });
      if (!found.ok) return providerProblem(found.error, found.message);
      return json(200, { name: found.value.registeredName, network: found.value.network, phone_masked: maskPhone(phone.phone) });
    }),
  );

  // Same rate-limiting note as above: this reveals account holders' names.
  router.add(
    "POST",
    "/recipients/verify-bank",
    withUser(async (request, _p, { userId }) => {
      const body = VerifyBankBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const account = ownAccount(userId, body.data.source_account_id);
      if (!account) return problem(404, "account_not_found", "No such account.");
      const bank = findBank(body.data.bank_code);
      if (!bank) return problem(400, "unknown_bank", "We don't know that bank.");
      const number = checkAccountNumber(body.data.account_number);
      if (!number.ok) return problem(400, "invalid_account_number", "A bank account number is 10 to 16 digits.");
      const provider = deps.providers[account.providerId];
      if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");
      const found = await provider.verifyBankAccount({ bankCode: bank.code, accountNumber: number.accountNumber });
      if (!found.ok) return providerProblem(found.error, found.message);
      return json(200, { name: found.value.accountName, bank_code: bank.code, bank_name: found.value.bankName, account_masked: maskAccount(number.accountNumber) });
    }),
  );

  // ROUTE-001: every account's own provider quotes this payment; the routes come back best first.
  // Read-only: nothing is prepared or sent, and the app still asks which account to use.
  router.add(
    "POST",
    "/payments/routes",
    withUser(async (request, _p, { userId }) => {
      const body = RoutesBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      let payee: { recipientPhoneE164: string; bankAccount?: { bankCode: string; accountNumber: string } };
      if (body.data.recipient_bank) {
        const bank = findBank(body.data.recipient_bank.bank_code);
        if (!bank) return problem(400, "unknown_bank", "We don't know that bank.");
        const number = checkAccountNumber(body.data.recipient_bank.account_number);
        if (!number.ok) return problem(400, "invalid_account_number", "A bank account number is 10 to 16 digits.");
        payee = { recipientPhoneE164: "", bankAccount: { bankCode: bank.code, accountNumber: number.accountNumber } };
      } else {
        const phone = normalizeGhanaPhone(body.data.recipient_phone!);
        if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.", { reason: phone.error });
        payee = { recipientPhoneE164: phone.phone.e164 };
      }
      return routesFor(userId, pesewas(body.data.amount_minor), payee);
    }),
  );

  router.add(
    "POST",
    "/bills/routes",
    withUser(async (request, _p, { userId }) => {
      const body = BillRoutesBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const bill = resolveBill(userId, body.data);
      if (!bill.ok) return bill.response;
      return routesFor(userId, bill.amount, { recipientPhoneE164: "", biller: { billerId: bill.billerId, reference: bill.reference } });
    }),
  );

  router.add(
    "POST",
    "/transactions/prepare",
    withUser(async (request, _p, { userId }) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) {
        return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters), the same one on every retry.");
      }
      const body = PrepareBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const paused = pausedProblem(userId);
      if (paused) return paused;

      const account = ownAccount(userId, body.data.source_account_id);
      if (!account) return problem(404, "account_not_found", "No such account.");
      let recipientId: string;
      if (body.data.recipient_bank) {
        const bank = findBank(body.data.recipient_bank.bank_code);
        if (!bank) return problem(400, "unknown_bank", "We don't know that bank.");
        const number = checkAccountNumber(body.data.recipient_bank.account_number);
        if (!number.ok) return problem(400, "invalid_account_number", "A bank account number is 10 to 16 digits.");
        recipientId = bankRecipientId({ bankCode: bank.code, accountNumber: number.accountNumber });
      } else {
        const phone = normalizeGhanaPhone(body.data.recipient_phone!);
        if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.", { reason: phone.error });
        recipientId = phone.phone.e164;
      }

      const draft = createTransaction(newId(), {
        amount: pesewas(body.data.amount_minor),
        fee: null,
        sourceAccountId: account.id,
        recipientId,
      });
      const created = transactions.create(userId, draft, { now: now(), idempotencyKey: key });
      if (!created.ok) return fromRepo(created);
      if (!created.value.created) return json(200, view(created.value, { replayed: true }));
      if (body.data.note) transactions.setNote(created.value.transaction.id, body.data.note);

      const prepared = await prepareWithProvider(created.value, account);
      if (prepared.status !== 200) return prepared;
      const hints = body.data.risk_hints;
      assess(userId, transactions.get(created.value.transaction.id)!, { scam: hints?.scam ?? null, nameMismatch: hints?.name_mismatch ?? false }, request);
      return json(201, view(transactions.get(created.value.transaction.id)!));
    }),
  );

  // BILL-001: the same lifecycle as a transfer, paying a biller. The biller is
  // checked when preparing, so the user sees the name on the bill before confirming.
  router.add(
    "POST",
    "/bills/prepare",
    withUser(async (request, _p, { userId }) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) {
        return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters), the same one on every retry.");
      }
      const body = BillPrepareBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const paused = pausedProblem(userId);
      if (paused) return paused;
      const account = ownAccount(userId, body.data.source_account_id);
      if (!account) return problem(404, "account_not_found", "No such account.");

      const bill = resolveBill(userId, body.data);
      if (!bill.ok) return bill.response;

      const draft = createTransaction(newId(), {
        amount: bill.amount,
        fee: null,
        sourceAccountId: account.id,
        recipientId: billRecipientId({ billerId: bill.billerId, reference: bill.reference }),
      });
      const created = transactions.create(userId, draft, { now: now(), idempotencyKey: key });
      if (!created.ok) return fromRepo(created);
      if (!created.value.created) return json(200, view(created.value, { replayed: true }));

      const prepared = await prepareWithProvider(created.value, account);
      return prepared.status === 200 ? json(201, (prepared.body as object)) : prepared;
    }),
  );

  // CASH-05: authorised agents (optionally for one network), so the user can find one.
  router.add(
    "GET",
    "/cash/agents",
    withUser(async (request) => {
      const network = request.query.network ?? null;
      if (network !== null && !["mtn", "telecel", "at"].includes(network)) return problem(400, "invalid_request", "Unknown network.");
      return json(200, {
        agents: agentsFor(network as CashNetwork | null).map((a) => ({ code: a.code, name: a.name, area: a.area, networks: a.networks, demo: true })),
      });
    }),
  );

  router.add(
    "POST",
    "/cash/agents/verify",
    withUser(async (request) => {
      const body = AgentCodeBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const agent = verifyAgent(body.data.agent_code);
      if (!agent.ok) return problem(422, agent.error, agent.message);
      return json(200, { code: agent.value.code, name: agent.value.name, area: agent.value.area, networks: agent.value.networks, authorised: true, demo: true });
    }),
  );

  router.add(
    "POST",
    "/cash/prepare",
    withUser(async (request, _p, { userId }) => {
      const key = request.headers["idempotency-key"];
      if (!key || key.length < 8 || key.length > 100) {
        return problem(400, "idempotency_key_required", "Send an Idempotency-Key header (8–100 characters), the same one on every retry.");
      }
      const body = CashBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      // A deposit brings money in, so it isn't paused.
      const paused = body.data.kind === "cash_out" ? pausedProblem(userId) : null;
      if (paused) return paused;
      const account = ownAccount(userId, body.data.account_id);
      if (!account) return problem(404, "account_not_found", "No such account.");
      const agent = findAgent(body.data.agent_code);
      if (!agent) return problem(422, "unknown_agent", "No agent has that code. Check the number on the agent's sign.");

      const draft = createTransaction(newId(), {
        amount: pesewas(body.data.amount_minor),
        fee: null,
        sourceAccountId: account.id,
        recipientId: cashRecipientId(body.data.kind, agent.code),
      });
      const created = transactions.create(userId, draft, { now: now(), idempotencyKey: key });
      if (!created.ok) return fromRepo(created);
      if (!created.value.created) return json(200, view(created.value, { replayed: true }));
      const prepared = await prepareWithProvider(created.value, account);
      return prepared.status === 200 ? json(201, prepared.body as object) : prepared;
    }),
  );

  router.add(
    "POST",
    "/transactions/:id/change",
    withUser(async (request, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      const body = ChangeBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);

      const bill = parseBillRecipient(stored.transaction.details.recipientId);
      if (bill && body.data.recipient_phone !== undefined) {
        return problem(409, "bill_recipient_fixed", "A bill payment's biller and reference can't be changed. Cancel it and start again.");
      }
      if (parseCashRecipient(stored.transaction.details.recipientId) && body.data.recipient_phone !== undefined) {
        return problem(409, "cash_agent_fixed", "The agent can't be changed. Cancel and start again with the other agent.");
      }
      if (parseBankRecipient(stored.transaction.details.recipientId) && body.data.recipient_phone !== undefined) {
        return problem(409, "bank_recipient_fixed", "A bank transfer's account can't be changed to a phone number. Cancel it and start again.");
      }
      if (bill && body.data.amount_minor !== undefined) {
        const biller = findBiller(bill.billerId);
        if (!biller || biller.bundles) return problem(409, "bundle_amount_fixed", "A bundle's price can't be changed. Cancel it and choose another bundle.");
        const amount = billAmount(biller, { amount: pesewas(body.data.amount_minor) });
        if (!amount.ok) return problem(422, amount.error, amount.message);
      }
      const changes: { amount?: ReturnType<typeof pesewas>; recipientId?: string } = {};
      if (body.data.amount_minor !== undefined) changes.amount = pesewas(body.data.amount_minor);
      if (body.data.recipient_phone !== undefined) {
        const phone = normalizeGhanaPhone(body.data.recipient_phone);
        if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.", { reason: phone.error });
        changes.recipientId = phone.phone.e164;
      }
      // The old fee no longer applies: it is quoted again below.
      const changed = apply(id!, { type: "change_details", changes: { ...changes, fee: null } });
      if (!changed.ok) return fromRepo(changed);
      if (changed.value.transaction.status !== "draft") return json(200, view(changed.value));

      const account = ownAccount(userId, changed.value.transaction.details.sourceAccountId);
      if (!account) return problem(404, "account_not_found", "No such account.");
      const prepared = await prepareWithProvider(changed.value, account);
      // A new amount or person: check again (only transfers were checked to begin with).
      if (prepared.status !== 200 || !risks.get(id!)) return prepared;
      assess(userId, transactions.get(id!)!, null, request);
      return json(200, view(transactions.get(id!)!));
    }),
  );

  router.add(
    "POST",
    "/transactions/:id/confirm",
    withUser(async (request, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      const body = ConfirmBody.safeParse(request.body);
      if (!body.success) {
        return problem(400, "invalid_request", "Confirm by sending back the amount_minor and fee_minor the user saw.");
      }
      const d = stored.transaction.details;
      if (body.data.amount_minor !== d.amount || body.data.fee_minor !== d.fee) {
        return problem(409, "details_changed", "The amount or fee changed since the user saw it. Show the new details and ask again.", {
          transaction: view(stored),
        });
      }
      const deposit = parseCashRecipient(d.recipientId)?.kind === "cash_in";
      const paused = deposit ? null : pausedProblem(userId);
      if (paused) return paused;
      // FRAUD-001: a high-risk warning must be acknowledged; the app can't skip it.
      const risk = risks.get(id!);
      if (risk?.level === "high" && risk.acknowledgedAt === null) {
        if (body.data.risk_acknowledged !== true) {
          return problem(409, "risk_acknowledgement_required", "This payment has a scam warning. Show it, and confirm only after the user says they have checked.", {
            transaction: view(stored),
          });
        }
        risks.acknowledge(id!, now());
        // The user went ahead despite the warning: an authorised reviewer looks at it too.
        new ReviewRepository(deps.db).flag(userId, "high_risk_payment", id!, now());
      }
      const confirmed = apply(id!, { type: "user_confirmed" });
      return confirmed.ok ? json(200, view(confirmed.value)) : fromRepo(confirmed);
    }),
  );

  router.add(
    "POST",
    "/transactions/:id/authorise",
    withUser(async (request, { id }, { userId }) => oneAtATime(id!, async () => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      if (parseCashRecipient(stored.transaction.details.recipientId)?.kind === "cash_in") {
        return problem(409, "agent_sends_deposit", "A cash deposit is sent by the agent from their phone. Give them the cash and wait for the confirmation.");
      }
      if (stored.transaction.status !== "awaiting_authentication") {
        return problem(409, "event_not_allowed", `The payment is "${stored.transaction.status}"; confirm it first.`);
      }
      const paused = pausedProblem(userId);
      if (paused) return paused;
      const context = transactions.getContext(id!);
      if (!context?.quoteId) return problem(409, "quote_not_found", "There is no fee quote for this payment.");
      const provider = deps.providers[context.providerId];
      // Whether the prompt is a development stand-in, or the provider's real one (the app can only check).
      const simulated = provider ? (await provider.getCapabilities()).simulatedPrompt === true : false;
      if (context.authorisationId) return json(200, view(stored, { instructions: null, simulated_prompt: simulated }));

      if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");
      const started = await provider.initiateAuthorisation({ transactionId: id!, quoteId: context.quoteId });
      if (!started.ok) return providerProblem(started.error, started.message, stored);
      transactions.setContext(id!, { ...context, authorisationId: started.value.authorisationId }, now());
      return json(200, view(stored, { instructions: started.value.instructions, simulated_prompt: simulated }));
    })),
  );

  router.add(
    "POST",
    "/transactions/:id/submit",
    withUser(async (request, { id }, { userId }) => oneAtATime(id!, async () => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      if (parseCashRecipient(stored.transaction.details.recipientId)?.kind === "cash_in") {
        return problem(409, "agent_sends_deposit", "A cash deposit is sent by the agent from their phone. Give them the cash and wait for the confirmation.");
      }
      return submitApproved(stored, userId);
    })),
  );

  router.add(
    "POST",
    "/transactions/:id/cancel",
    withUser(async (request, { id }, { userId }) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      if (!ownTransaction(userId, id!)) return problem(404, "not_found", "No such transaction.");
      // Being sent right now (by the app or the server's own check): never mark it cancelled while
      // the provider may be paying it out. The status shows the outcome in a moment.
      if (busy.has(id!)) return problem(409, "in_progress", "This payment is being sent right now. Check its status in a moment.");
      const cancelled = apply(id!, { type: "cancel" });
      if (!cancelled.ok) {
        return problem(409, cancelled.error, "This payment can no longer be cancelled here: it was already sent or finished.");
      }
      return json(200, view(cancelled.value));
    }),
  );

  // FRAUD-001: the user reports a payment as a possible scam. It is stopped if it hasn't been sent,
  // and kept as a report for review. Money already sent isn't recalled here (that's a dispute).
  router.add(
    "POST",
    "/transactions/:id/report-scam",
    withUser(async (request, { id }, { userId }) => {
      const body = ReportScamBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      // The report is always kept; a payment being sent right now isn't marked stopped (it may be paid out).
      const cancelled: RepoResult<Stored> = busy.has(id!) ? { ok: false, error: "event_not_allowed", message: "Being sent right now." } : apply(id!, { type: "cancel" });
      const report = risks.report(userId, { id: `FR-${randomUUID()}`, transactionId: id!, reason: body.data.reason }, now());
      const latest = cancelled.ok ? cancelled.value : transactions.get(id!)!;
      return json(201, {
        report: { id: report.id, reason: report.reason, status: report.status, created_at: report.createdAt },
        stopped: cancelled.ok,
        transaction: view(latest),
      });
    }),
  );

  router.add(
    "GET",
    "/fraud/reports",
    withUser(async (_r, _p, { userId }) =>
      json(200, {
        reports: risks.reports(userId).map((r) => ({ id: r.id, transaction_id: r.transactionId, reason: r.reason, status: r.status, created_at: r.createdAt })),
      }),
    ),
  );

  router.add(
    "GET",
    "/transactions",
    withUser(async (_r, _p, { userId }) => json(200, { transactions: transactions.listByUser(userId).map((s) => view(s)) })),
  );

  router.add(
    "GET",
    "/transactions/:id",
    withUser(async (_r, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      return stored ? json(200, view(stored)) : problem(404, "not_found", "No such transaction.");
    }),
  );

  /** Ask the provider about a payment that is still in flight; record what it says. */
  const checkWithProvider = async (stored: Stored): Promise<ApiResponse> => {
    const id = stored.transaction.id;
    const reference = stored.transaction.providerReference;
    if (!reference || !IN_FLIGHT.includes(stored.transaction.status)) return json(200, view(stored));
    const context = transactions.getContext(id);
    const provider = context ? deps.providers[context.providerId] : undefined;
    if (!provider) return problem(503, "provider_unavailable", "This account's provider is not available.");

    const status = await provider.getTransactionStatus(reference);
    if (!status.ok) return providerProblem(status.error, status.message, stored);
    transactions.recordCallback(id, { providerReference: reference, status: status.value.status, channel: "status_query", receivedAt: now().toISOString() });
    const updated = apply(id, { type: "provider_status", status: status.value.status, providerReference: reference });
    return updated.ok ? json(200, view(updated.value)) : fromRepo(updated);
  };

  router.add(
    "GET",
    "/transactions/:id/status",
    withUser(async (_r, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      return checkWithProvider(stored);
    }),
  );

  router.add(
    "GET",
    "/transactions/:id/receipt",
    withUser(async (_r, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      const receipt = receiptOf(stored);
      if (!receipt) return problem(409, "no_receipt", "A receipt is issued once the provider confirms the payment was successful.");
      return json(200, receipt);
    }),
  );

  // CASH-05: report a problem with the references attached. A person follows it up; nothing is reversed automatically.
  router.add(
    "POST",
    "/transactions/:id/report",
    withUser(async (request, { id }, { userId }) => {
      const stored = ownTransaction(userId, id!);
      if (!stored) return problem(404, "not_found", "No such transaction.");
      const body = ReportBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      if (/\b\d{4,6}\b/.test(body.data.note ?? "") && /\b(pin|code|otp|password)\b/i.test(body.data.note ?? "")) {
        return problem(400, "looks_like_secret", "Please don't write a PIN, password or code here. We never need it.");
      }
      const caseId = `CASE-${randomUUID().slice(0, 8).toUpperCase()}`;
      const at = now().toISOString();
      deps.db
        .prepare("INSERT INTO support_tickets (id, user_id, transaction_id, reason, note, status_at_report, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(caseId, userId, id!, body.data.reason, body.data.note || null, stored.transaction.status, at);
      return json(201, { case_id: caseId, reason: body.data.reason, status_at_report: stored.transaction.status, created_at: at, provider_reference: stored.transaction.providerReference, ...cashView(stored) });
    }),
  );

  // Status recovery (PRD §36.1): when the app opens again, ask the providers about every
  // payment that was still in flight. Never re-sends anything; it only asks.
  router.add(
    "POST",
    "/transactions/check-in-flight",
    withUser(async (request, _p, { userId }) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const inFlight = transactions.listByUser(userId).filter((s) => s.transaction.providerReference && IN_FLIGHT.includes(s.transaction.status));
      const results = [];
      for (const stored of inFlight) {
        const response = await checkWithProvider(stored);
        const body = response.body as { status?: TransactionStatus; transaction?: { status: TransactionStatus } };
        const after = response.status === 200 ? body.status : undefined;
        results.push({ id: stored.transaction.id, before: stored.transaction.status, after: after ?? stored.transaction.status, reachable: response.status === 200 });
      }
      return json(200, { checked: results.length, results });
    }),
  );

  const reconcileApprovals: PaymentsApi["reconcileApprovals"] = async ({ transactionId, olderThanMs = 0, notOlderThanMs = 24 * 3600_000 }) => {
    const at = now().getTime();
    const rows = (
      transactionId
        ? deps.db.prepare("SELECT id, user_id FROM transactions WHERE id = ? AND status = 'awaiting_authentication'").all(transactionId)
        : deps.db
            .prepare("SELECT id, user_id FROM transactions WHERE status = 'awaiting_authentication' AND updated_at <= ? AND updated_at >= ? ORDER BY updated_at")
            .all(new Date(at - olderThanMs).toISOString(), new Date(at - notOlderThanMs).toISOString())
    ) as Array<{ id: string; user_id: string }>;
    const results: Array<{ id: string; status: string }> = [];
    for (const row of rows) {
      const stored = transactions.get(row.id);
      if (!stored || !transactions.getContext(row.id)?.authorisationId) continue;
      await oneAtATime(row.id, () => submitApproved(stored, row.user_id));
      results.push({ id: row.id, status: transactions.get(row.id)?.transaction.status ?? "unknown" });
    }
    return { checked: results.length, results };
  };

  return Object.assign(router.handler(), { reconcileApprovals });
}

/** A hint for the app: what the user (or app) should do next. */
function nextStep(status: TransactionStatus, context: ProviderContext | null): string | null {
  switch (status) {
    case "draft":
    case "recipient_verified":
      // A provider check failed (e.g. unknown number, low balance): fix the details and try again.
      return "change_details";
    case "awaiting_confirmation":
      return "confirm";
    case "awaiting_authentication":
      return context?.authorisationId ? "approve_on_provider_prompt_then_submit" : "authorise";
    case "submitted":
    case "processing":
    case "pending":
    case "unknown":
      return "check_status";
    default:
      return null;
  }
}

