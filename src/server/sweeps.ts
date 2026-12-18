/**
 * Sending automatic transfers (smart automation sweeps).
 *
 * When money arrives, the rule engine records a "planned" transfer. This
 * runner turns each one into an ordinary payment and sends it with the rule's
 * standing approval (mandate). The payment goes through the same lifecycle as
 * a payment the user makes by voice; the only difference is the
 * "mandate_authorised" step in place of the user's tap and prompt.
 *
 * Never twice:
 *  - A planned transfer maps to one payment: it is created with the key
 *    "sweep-<execution id>", and automation_transfers links them (one row each).
 *  - The provider debits at most once per payment ID, so resuming after a
 *    crash or an outage (payment still "authorised") is safe.
 *  - Runs for the same user are queued, never interleaved.
 *
 * Checked again at sending time, because the user may have acted since the
 * transfer was planned: the rule must still be active, with an unexpired
 * mandate, and both accounts must still be the user's.
 *
 * The daily limit counts planned transfers, including any that later fail,
 * so a failure can only make the rule send less, never more.
 */

import { randomUUID } from "node:crypto";
import { createTransaction, transition, type Transaction, type TransactionEvent, type TransactionStatus } from "../lifecycle.js";
import type { Execution } from "../automation.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import { AccountRepository, AutomationRepository, NotificationRepository, TransactionRepository, type AccountRecord, type Database } from "../db/index.js";
import { walletPhone } from "./automation.js";
import { tellApart } from "../notifications.js";

export type SweepDeps = {
  db: Database;
  providers: Readonly<Record<string, FinancialProviderAdapter>>;
  now?: () => Date;
  newId?: () => string;
};

export type SweepOutcome = {
  executionId: string;
  transactionId: string | null;
  /** The payment's status after this run (null when no payment was made). */
  status: TransactionStatus | null;
  /** Why it was not sent or was refused; "provider_unavailable" means it will be tried again. */
  reason: string | null;
};

/** Refusals that will not change by trying again: the payment is cancelled. */
const RETRYABLE = new Set(["provider_unavailable"]);

export function createSweepRunner(deps: SweepDeps): { run: (userId: string) => Promise<SweepOutcome[]> } {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `tx_${randomUUID()}`);
  const accounts = new AccountRepository(deps.db);
  const automation = new AutomationRepository(deps.db);
  const transactions = new TransactionRepository(deps.db);
  const notices = new NotificationRepository(deps.db);
  const queues = new Map<string, Promise<unknown>>();

  /** Not sent at all: record why (once). */
  const notSent = (userId: string, e: Execution, reason: string): SweepOutcome => {
    automation.recordTransfer(userId, { executionId: e.id, transactionId: null, reason }, now());
    return { executionId: e.id, transactionId: null, status: null, reason };
  };

  /** Cancel a payment that can't go ahead (it never reached the provider, or the provider refused it). */
  const cancel = (e: Execution, tx: Transaction, reason: string): SweepOutcome => {
    const result = transactions.apply(tx.id, { type: "cancel" }, now());
    automation.setTransferReason(e.id, reason);
    return { executionId: e.id, transactionId: tx.id, status: result.ok ? result.value.transaction.status : tx.status, reason };
  };

  /**
   * "Approve each time": prepare the transfer like any payment (name check and fee from the
   * provider) and stop at "awaiting_confirmation". The user then confirms it in the app and
   * approves the provider's own prompt (the usual confirm, authorise and submit endpoints).
   * Nothing here can move money. Nothing is stored until the provider has answered, so a
   * provider outage is simply tried again on the next run.
   */
  async function prepareForUser(
    userId: string,
    e: Execution,
    ruleName: string,
    provider: FinancialProviderAdapter,
    source: AccountRecord,
    destination: AccountRecord,
  ): Promise<SweepOutcome> {
    const phone = destination.kind === "mobile_money" ? walletPhone(destination.providerAccountRef) : null;
    if (!phone) return notSent(userId, e, "destination_not_reachable");
    const id = newId();
    const refused = (error: string) =>
      RETRYABLE.has(error) ? { executionId: e.id, transactionId: null, status: null, reason: error } : notSent(userId, e, error);

    let checked: Awaited<ReturnType<FinancialProviderAdapter["verifyRecipient"]>>;
    let quote: Awaited<ReturnType<FinancialProviderAdapter["quoteTransaction"]>>;
    try {
      checked = await provider.verifyRecipient({ phoneE164: phone });
      if (!checked.ok) return refused(checked.error);
      quote = await provider.quoteTransaction({ transactionId: id, sourceAccountId: source.providerAccountRef, amount: e.amount, recipientPhoneE164: phone });
      if (!quote.ok) return refused(quote.error);
    } catch {
      return refused("provider_unavailable");
    }

    let draft = createTransaction(id, { amount: e.amount, fee: null, sourceAccountId: source.id, recipientId: phone });
    const events: TransactionEvent[] = [{ type: "start_validation" }, { type: "recipient_verified" }, { type: "fee_quoted", fee: quote.value.fee }, { type: "request_confirmation" }];
    for (const event of events) {
      const next = transition(draft, event, now());
      if (!next.ok) throw new Error(`Sweep ${e.id}: ${next.message}`);
      draft = next.transaction;
    }
    const created = transactions.create(userId, draft, { now: now(), idempotencyKey: `sweep-${e.id}` });
    if (!created.ok) throw new Error(`Sweep ${e.id}: ${created.message}`);
    const tx = created.value.transaction;
    transactions.setContext(
      tx.id,
      {
        providerId: source.providerId,
        recipientName: destination.displayName,
        recipientNetwork: checked.value.network,
        quoteId: quote.value.quoteId,
        quoteExpiresAt: quote.value.expiresAt,
        authorisationId: null,
      },
      now(),
    );
    automation.recordTransfer(userId, { executionId: e.id, transactionId: tx.id, reason: null }, now());
    notices.add(
      userId,
      "rule_ready",
      { transaction_id: tx.id, amount_minor: tx.details.amount, rule_id: e.ruleId, rule_name: ruleName,
        ...tellApart({ name: source.displayName, masked: source.identifierMasked }, { name: destination.displayName, masked: destination.identifierMasked }),
      },
      `ready:${tx.id}`,
      now(),
    );
    return { executionId: e.id, transactionId: tx.id, status: tx.status, reason: null };
  }

  async function send(userId: string, e: Execution): Promise<SweepOutcome> {
    const rule = automation.load(userId).rules.find((r) => r.id === e.ruleId);
    const existingId = automation.transfers(userId).get(e.id)?.transactionId ?? null;
    const existing = existingId ? transactions.get(existingId)?.transaction ?? null : null;

    // Is the rule still allowed to move money?
    const blocked =
      !rule ? "rule_deleted"
      : rule.status !== "active" ? "rule_not_active"
      : !rule.mandateId && rule.approval !== "each_time" ? "no_mandate"
      : rule.mandateExpiresAt !== null && Date.parse(rule.mandateExpiresAt) <= now().getTime() ? "mandate_expired"
      : null;
    const owned = accounts.accountsOf(userId, now());
    const source = owned.find((a) => a.id === rule?.sourceAccountId);
    const destination = owned.find((a) => a.id === rule?.destinationAccountId);
    const reason = blocked ?? (!source || !destination ? "account_missing" : null);
    if (reason || !rule || !source || !destination) {
      return existing ? cancel(e, existing, reason ?? "account_missing") : notSent(userId, e, reason ?? "account_missing");
    }
    const provider = deps.providers[source.providerId];
    if (!provider) return { executionId: e.id, transactionId: existingId, status: existing?.status ?? null, reason: "provider_unavailable" };

    if (rule.approval === "each_time") return existing ? { executionId: e.id, transactionId: existing.id, status: existing.status, reason: null } : prepareForUser(userId, e, rule.name, provider, source, destination);

    // 1. The payment, prepared and authorised by the mandate (or the one made by an earlier run).
    let tx = existing;
    if (!tx) {
      const events: TransactionEvent[] = [
        { type: "start_validation" },
        // The destination is one of the user's own linked accounts (checked above).
        { type: "recipient_verified" },
        { type: "fee_quoted", fee: e.fee },
        { type: "mandate_authorised", mandateId: rule.mandateId! },
      ];
      let draft = createTransaction(newId(), { amount: e.amount, fee: null, sourceAccountId: source.id, recipientId: destination.id });
      for (const event of events) {
        const next = transition(draft, event, now());
        if (!next.ok) throw new Error(`Sweep ${e.id}: ${next.message}`);
        draft = next.transaction;
      }
      const created = transactions.create(userId, draft, { now: now(), idempotencyKey: `sweep-${e.id}` });
      if (!created.ok) throw new Error(`Sweep ${e.id}: ${created.message}`);
      tx = created.value.transaction;
      transactions.setContext(
        tx.id,
        { providerId: source.providerId, recipientName: destination.displayName, recipientNetwork: null, quoteId: null, quoteExpiresAt: null, authorisationId: rule.mandateId },
        now(),
      );
      automation.recordTransfer(userId, { executionId: e.id, transactionId: tx.id, reason: null }, now());
    }
    if (tx.status !== "authorised") return { executionId: e.id, transactionId: tx.id, status: tx.status, reason: null };

    // 2. Send it. The provider never debits twice for the same payment ID.
    let answer: Awaited<ReturnType<FinancialProviderAdapter["debitUnderMandate"]>>;
    try {
      answer = await provider.debitUnderMandate({
        mandateId: tx.authorisationReference!,
        transactionId: tx.id,
        sourceAccountId: source.providerAccountRef,
        amount: tx.details.amount,
        fee: tx.details.fee!,
        destination: { providerId: destination.providerId, accountId: destination.providerAccountRef },
      });
    } catch {
      // No answer: it may or may not have arrived. Stays authorised; the next run asks again (safe: idempotent).
      return { executionId: e.id, transactionId: tx.id, status: tx.status, reason: "provider_unavailable" };
    }
    if (!answer.ok) {
      return RETRYABLE.has(answer.error) ? { executionId: e.id, transactionId: tx.id, status: tx.status, reason: answer.error } : cancel(e, tx, answer.error);
    }

    // 3. Record what the provider said, through the lifecycle.
    const reference = answer.value.providerReference;
    transactions.recordCallback(tx.id, { providerReference: reference, status: answer.value.status, channel: "submit_response", receivedAt: now().toISOString() });
    const submitted = transactions.apply(tx.id, { type: "submitted", providerReference: reference }, now());
    if (!submitted.ok) throw new Error(`Sweep ${e.id}: ${submitted.message}`);
    const settled = transactions.apply(tx.id, { type: "provider_status", status: answer.value.status, providerReference: reference }, now());
    const final = settled.ok ? settled.value.transaction : submitted.value.transaction;
    return { executionId: e.id, transactionId: tx.id, status: final.status, reason: null };
  }

  return {
    run(userId) {
      const previous = queues.get(userId) ?? Promise.resolve();
      const current = previous.catch(() => undefined).then(async () => {
        const outcomes: SweepOutcome[] = [];
        for (const e of automation.sweepsToRun(userId)) outcomes.push(await send(userId, e));
        return outcomes;
      });
      queues.set(userId, current);
      return current;
    },
  };
}
