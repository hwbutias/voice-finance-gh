/**
 * End-to-end: the step 3 lifecycle driven by the step 5 mock provider.
 * These follow the PRD's mandatory acceptance scenarios (§36.1).
 */
import { describe, expect, it } from "vitest";
import {
  createTransaction,
  isSafeToRetry,
  transition,
  type Transaction,
  type TransactionEvent,
} from "../src/lifecycle.js";
import { cedis, formatCedis } from "../src/money.js";
import { DEMO_DIRECTORY } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import type { ProviderResult } from "../src/provider/types.js";

const AMA = "+233558800487";

function value<T>(result: ProviderResult<T>): T {
  if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
  return result.value;
}

function apply(tx: Transaction, event: TransactionEvent): Transaction {
  const result = transition(tx, event);
  if (!result.ok) throw new Error(`${event.type}: ${result.message}`);
  return result.transaction;
}

function setup() {
  const provider = new MockProvider({
    providerId: "telecel-cash",
    providerName: "Telecel Cash",
    kind: "mobile_money",
    accounts: [{ id: "telecel-main", displayName: "Telecel Cash", balance: cedis(600) }],
    directory: DEMO_DIRECTORY,
    fee: { basisPoints: 100, min: cedis(0), max: cedis(10) },
  });
  return { provider };
}

/** "Send 100 cedis to 055 880 0487" up to the moment of submission. */
async function prepareAndAuthorise(provider: MockProvider) {
  let tx = createTransaction("tx-1", { amount: cedis(100), fee: null, sourceAccountId: "telecel-main", recipientId: AMA });
  tx = apply(tx, { type: "start_validation" });

  const recipient = value(await provider.verifyRecipient({ phoneE164: AMA }));
  expect(recipient.registeredName).toBe("Ama Mensah");
  tx = apply(tx, { type: "recipient_verified" });

  const quote = value(
    await provider.quoteTransaction({ transactionId: tx.id, sourceAccountId: "telecel-main", amount: tx.details.amount, recipientPhoneE164: AMA }),
  );
  tx = apply(tx, { type: "fee_quoted", fee: quote.fee });
  tx = apply(tx, { type: "request_confirmation" });
  expect(formatCedis(quote.total)).toBe("GH₵101.00");

  tx = apply(tx, { type: "user_confirmed" });
  const auth = value(await provider.initiateAuthorisation({ transactionId: tx.id, quoteId: quote.quoteId }));
  provider.approveAuthorisation(auth.authorisationId); // user approves on the provider's own prompt
  tx = apply(tx, { type: "authorisation_approved", authorisationReference: auth.authorisationId });
  return tx;
}

async function submit(provider: MockProvider, tx: Transaction) {
  const submitted = value(await provider.submitTransaction(tx.id, tx.authorisationReference ?? ""));
  let next = apply(tx, { type: "submitted", providerReference: submitted.providerReference });
  next = apply(next, { type: "provider_status", status: submitted.status, providerReference: submitted.providerReference });
  return next;
}

describe("voice payment to an unsaved number (PRD §12.1)", () => {
  it("completes only after the provider confirms", async () => {
    const { provider } = setup();
    const tx = await submit(provider, await prepareAndAuthorise(provider));
    expect(tx.status).toBe("successful");
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(499));
  });
});

describe("unknown status: no unsafe retry (PRD §35, §36.1)", () => {
  it("blocks retry while unknown, then recovers the real outcome from the provider", async () => {
    const { provider } = setup();
    provider.queueOutcome("unknown");
    let tx = await submit(provider, await prepareAndAuthorise(provider));

    expect(tx.status).toBe("unknown");
    expect(isSafeToRetry(tx)).toBe(false);

    // Later (or after the app was closed and reopened) we ask the provider.
    provider.settle(tx.providerReference ?? "", "successful");
    const status = value(await provider.getTransactionStatus(tx.providerReference ?? ""));
    tx = apply(tx, { type: "provider_status", status: status.status, providerReference: status.providerReference });

    expect(tx.status).toBe("successful");
    // Debited exactly once.
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(499));
  });
});

describe("debited but unsettled cross-rail transfer (addendum §2)", () => {
  it("stays pending, can be disputed, and a failed settlement refunds", async () => {
    const { provider } = setup();
    provider.queueOutcome("pending");
    let tx = await submit(provider, await prepareAndAuthorise(provider));

    expect(tx.status).toBe("pending");
    expect(isSafeToRetry(tx)).toBe(false);
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(499));

    tx = apply(tx, { type: "open_dispute" });
    provider.settle(tx.providerReference ?? "", "failed");
    tx = apply(tx, { type: "dispute_resolved", outcome: "failed" });

    expect(tx.status).toBe("failed");
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(600));
    expect(tx.history.map((h) => h.to)).toContain("disputed");
  });
});

describe("duplicate submission (PRD §36.1)", () => {
  it("a repeated submit and a duplicate callback change nothing", async () => {
    const { provider } = setup();
    const authorised = await prepareAndAuthorise(provider);
    const tx = await submit(provider, authorised);

    const again = value(await provider.submitTransaction(authorised.id, authorised.authorisationReference ?? ""));
    const duplicate = transition(tx, { type: "provider_status", status: again.status, providerReference: again.providerReference });

    expect(duplicate).toEqual({ ok: true, transaction: tx });
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(499));
  });
});

describe("provider outage (PRD §35)", () => {
  it("does not submit; the transaction stays authorised and nothing moves", async () => {
    const { provider } = setup();
    const tx = await prepareAndAuthorise(provider);
    provider.setAvailable(false);

    const result = await provider.submitTransaction(tx.id, tx.authorisationReference ?? "");
    expect(result).toMatchObject({ ok: false, error: "provider_unavailable" });
    expect(tx.status).toBe("authorised");

    provider.setAvailable(true);
    expect(value(await provider.getBalance("telecel-main")).available).toBe(cedis(600));
  });
});
