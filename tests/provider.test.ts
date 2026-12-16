import { describe, expect, it } from "vitest";
import { cedis, pesewas } from "../src/money.js";
import { DEMO_DIRECTORY, DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { calculateFee, MockProvider, type MockProviderConfig } from "../src/provider/mock.js";
import type { ProviderResult } from "../src/provider/types.js";

const AMA = "+233558800487";

function makeProvider(overrides: Partial<MockProviderConfig> = {}) {
  let clock = new Date("2026-12-15T10:00:00Z");
  const provider = new MockProvider({
    providerId: "telecel-cash",
    providerName: "Telecel Cash",
    kind: "mobile_money",
    accounts: [{ id: "telecel-main", displayName: "Telecel Cash", balance: cedis(600), number: "020 555 0101" }],
    directory: DEMO_DIRECTORY,
    fee: { basisPoints: 100, min: pesewas(50), max: cedis(10) },
    now: () => clock,
    ...overrides,
  });
  const advance = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  return { provider, advance };
}

function value<T>(result: ProviderResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error}: ${result.message}`);
  return result.value;
}

async function balanceOf(provider: MockProvider, id = "telecel-main") {
  return value(await provider.getBalance(id)).available;
}

/** Quote, authorise and approve; returns the authorisation ID ready to submit. */
async function approvedPayment(provider: MockProvider, transactionId = "tx-1", amount = cedis(100)) {
  const quote = value(
    await provider.quoteTransaction({ transactionId, sourceAccountId: "telecel-main", amount, recipientPhoneE164: AMA }),
  );
  const auth = value(await provider.initiateAuthorisation({ transactionId, quoteId: quote.quoteId }));
  provider.approveAuthorisation(auth.authorisationId);
  return { quote, authorisationId: auth.authorisationId };
}

describe("calculateFee()", () => {
  const fee = { basisPoints: 100, min: pesewas(50), max: cedis(10) };

  it.each([
    [cedis(100), 100], // 1% of GH₵100 = GH₵1.00
    [cedis(10), 50], // 1% = GH₵0.10, raised to the GH₵0.50 minimum
    [cedis(5_000), 1_000], // 1% = GH₵50, capped at GH₵10
    [pesewas(10_001), 101], // GH₵1.0001 rounds UP to GH₵1.01
  ])("fee on %i pesewas is %i pesewas", (amount, expected) => {
    expect(calculateFee(amount, fee)).toBe(expected);
  });
});

describe("capabilities", () => {
  it("is labelled as demo", async () => {
    const { provider } = makeProvider();
    expect(await provider.getCapabilities()).toMatchObject({ providerName: "Telecel Cash", demo: true });
  });

  it("returns a clear unsupported answer for mandates by default", async () => {
    const { provider } = makeProvider();
    const result = await provider.createMandate({ sourceAccountId: "telecel-main", maxAmountPerDebit: cedis(10), expiresAt: "2027-01-01" });
    expect(result).toMatchObject({ ok: false, error: "unsupported_capability" });
  });

  it("supports mandates when configured, and revokes them", async () => {
    const { provider } = makeProvider({ capabilities: ["mandates"] });
    const mandate = value(await provider.createMandate({ sourceAccountId: "telecel-main", maxAmountPerDebit: cedis(10), expiresAt: "2027-01-01" }));
    expect(value(await provider.revokeMandate(mandate.mandateId))).toBeUndefined();
    expect(await provider.revokeMandate(mandate.mandateId)).toMatchObject({ ok: false, error: "mandate_not_found" });
  });

  it("demo mandates: GCB and MTN support them, Telecel and AT do not", () => {
    const supports = (id: string) => (DEMO_PROVIDERS.find((p) => p.providerId === id)?.capabilities ?? []).includes("mandates");
    expect(supports("gcb-bank")).toBe(true);
    expect(supports("mtn-momo")).toBe(true);
    expect(supports("telecel-cash")).toBe(false);
    expect(supports("at-money")).toBe(false);
  });
});

describe("accounts and recipients", () => {
  it("links an account only after the user approves on the provider's prompt", async () => {
    const { provider } = makeProvider();
    const started = value(await provider.linkAccount({ accountNumber: "+233205550101" }));
    expect(started.status).toBe("awaiting_approval");
    expect(started.instructions).toMatch(/never asks for your PIN/);
    expect(value(await provider.linkStatus(started.linkId)).status).toBe("awaiting_approval");
    provider.approveLink(started.linkId);
    expect(value(await provider.linkStatus(started.linkId))).toMatchObject({ status: "approved", accountId: "telecel-main", displayName: "Telecel Cash" });
  });

  it("can be declined, and refuses numbers it doesn't hold", async () => {
    const { provider } = makeProvider();
    const started = value(await provider.linkAccount({ accountNumber: "0205550101" }));
    provider.declineLink(started.linkId);
    expect(value(await provider.linkStatus(started.linkId)).status).toBe("declined");
    expect(await provider.linkAccount({ accountNumber: "0209999999" })).toMatchObject({ ok: false, error: "account_not_found" });
    expect(await provider.linkAccount({ accountId: "nope" })).toMatchObject({ ok: false, error: "account_not_found" });
    // Reconnecting asks by the provider's own reference.
    expect(value(await provider.linkAccount({ accountId: "telecel-main" })).status).toBe("awaiting_approval");
  });

  it("returns the registered name and current network", async () => {
    const { provider } = makeProvider();
    expect(value(await provider.verifyRecipient({ phoneE164: AMA }))).toEqual({
      registeredName: "Ama Mensah",
      network: "MTN",
      phoneE164: AMA,
    });
  });

  it("never invents a name for an unknown number", async () => {
    const { provider } = makeProvider();
    expect(await provider.verifyRecipient({ phoneE164: "+233509999999" })).toMatchObject({
      ok: false,
      error: "recipient_not_found",
    });
  });

  it("reports balance with a timestamp", async () => {
    const { provider } = makeProvider();
    expect(value(await provider.getBalance("telecel-main"))).toEqual({
      accountId: "telecel-main",
      available: cedis(600),
      asOf: "2026-12-15T10:00:00.000Z",
    });
  });
});

describe("quotes", () => {
  it("quotes amount, fee and total", async () => {
    const { provider } = makeProvider();
    const quote = value(
      await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(100), recipientPhoneE164: AMA }),
    );
    expect(quote).toMatchObject({ amount: cedis(100), fee: cedis(1), total: cedis(101), expiresAt: "2026-12-15T10:05:00.000Z" });
  });

  it("refuses when the balance cannot cover amount plus fee", async () => {
    const { provider } = makeProvider();
    // GH₵600 balance; GH₵595 + GH₵5.95 fee = GH₵600.95
    const result = await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(595), recipientPhoneE164: AMA });
    expect(result).toMatchObject({ ok: false, error: "insufficient_funds" });
  });

  it.each([0, -100, 1.5])("refuses an invalid amount (%d)", async (amount) => {
    const { provider } = makeProvider();
    const result = await provider.quoteTransaction({
      transactionId: "tx-1",
      sourceAccountId: "telecel-main",
      amount: amount as never,
      recipientPhoneE164: AMA,
    });
    expect(result).toMatchObject({ ok: false, error: "invalid_request" });
  });

  it("an expired quote cannot be authorised", async () => {
    const { provider, advance } = makeProvider();
    const quote = value(
      await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(100), recipientPhoneE164: AMA }),
    );
    advance(5 * 60_000 + 1);
    expect(await provider.initiateAuthorisation({ transactionId: "tx-1", quoteId: quote.quoteId })).toMatchObject({
      ok: false,
      error: "quote_expired",
    });
  });

  it("a quote cannot be used for a different transaction", async () => {
    const { provider } = makeProvider();
    const quote = value(
      await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(100), recipientPhoneE164: AMA }),
    );
    expect(await provider.initiateAuthorisation({ transactionId: "tx-OTHER", quoteId: quote.quoteId })).toMatchObject({
      ok: false,
      error: "quote_not_found",
    });
  });
});

describe("authorisation (PIN stays with the provider)", () => {
  it("is clearly labelled as demo and says the app never asks for a PIN", async () => {
    const { provider } = makeProvider();
    const quote = value(
      await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(100), recipientPhoneE164: AMA }),
    );
    const auth = value(await provider.initiateAuthorisation({ transactionId: "tx-1", quoteId: quote.quoteId }));
    expect(auth.status).toBe("awaiting_user_approval");
    expect(auth.instructions).toMatch(/^DEMO ONLY/);
    expect(auth.instructions).toContain("never asks for your PIN");
    expect(Object.keys(auth).some((k) => /pin|otp|password/i.test(k))).toBe(false);
  });

  it("cannot submit before the user approves", async () => {
    const { provider } = makeProvider();
    const quote = value(
      await provider.quoteTransaction({ transactionId: "tx-1", sourceAccountId: "telecel-main", amount: cedis(100), recipientPhoneE164: AMA }),
    );
    const auth = value(await provider.initiateAuthorisation({ transactionId: "tx-1", quoteId: quote.quoteId }));
    expect(await provider.submitTransaction("tx-1", auth.authorisationId)).toMatchObject({
      ok: false,
      error: "authorisation_not_approved",
    });
  });

  it("a declined authorisation cannot be submitted", async () => {
    const { provider } = makeProvider();
    const { authorisationId } = await approvedPayment(provider);
    provider.declineAuthorisation(authorisationId);
    expect(await provider.submitTransaction("tx-1", authorisationId)).toMatchObject({ ok: false, error: "authorisation_declined" });
    expect(await balanceOf(provider)).toBe(cedis(600));
  });

  it("an authorisation cannot be reused for another transaction", async () => {
    const { provider } = makeProvider();
    const { authorisationId } = await approvedPayment(provider);
    expect(await provider.submitTransaction("tx-2", authorisationId)).toMatchObject({ ok: false, error: "authorisation_not_found" });
  });
});

describe("submission outcomes", () => {
  it("successful: debits amount plus fee", async () => {
    const { provider } = makeProvider();
    const { authorisationId } = await approvedPayment(provider);
    const result = value(await provider.submitTransaction("tx-1", authorisationId));
    expect(result.status).toBe("successful");
    expect(await balanceOf(provider)).toBe(cedis(499)); // 600 - 100 - 1 fee
  });

  it("failed: nothing is debited", async () => {
    const { provider } = makeProvider();
    provider.queueOutcome("failed");
    const { authorisationId } = await approvedPayment(provider);
    expect(value(await provider.submitTransaction("tx-1", authorisationId)).status).toBe("failed");
    expect(await balanceOf(provider)).toBe(cedis(600));
  });

  it("pending: debited but not settled; a later failure refunds", async () => {
    const { provider } = makeProvider();
    provider.queueOutcome("pending");
    const { authorisationId } = await approvedPayment(provider);
    const { providerReference } = value(await provider.submitTransaction("tx-1", authorisationId));
    expect(await balanceOf(provider)).toBe(cedis(499));

    provider.settle(providerReference, "failed");
    expect(value(await provider.getTransactionStatus(providerReference)).status).toBe("failed");
    expect(await balanceOf(provider)).toBe(cedis(600));
  });

  it("unknown can later settle as successful", async () => {
    const { provider } = makeProvider();
    provider.queueOutcome("unknown");
    const { authorisationId } = await approvedPayment(provider);
    const { providerReference } = value(await provider.submitTransaction("tx-1", authorisationId));
    provider.settle(providerReference, "successful");
    expect(value(await provider.getTransactionStatus(providerReference)).status).toBe("successful");
    expect(await balanceOf(provider)).toBe(cedis(499));
  });

  it("submitting the same transaction twice never debits twice", async () => {
    const { provider } = makeProvider();
    const { authorisationId } = await approvedPayment(provider);
    const first = value(await provider.submitTransaction("tx-1", authorisationId));
    const second = value(await provider.submitTransaction("tx-1", authorisationId));
    expect(second).toEqual(first);
    expect(await balanceOf(provider)).toBe(cedis(499));
  });

  it("re-checks the balance at submission time", async () => {
    const { provider } = makeProvider();
    const first = await approvedPayment(provider, "tx-1", cedis(400));
    const second = await approvedPayment(provider, "tx-2", cedis(400));
    value(await provider.submitTransaction("tx-1", first.authorisationId));
    expect(await provider.submitTransaction("tx-2", second.authorisationId)).toMatchObject({
      ok: false,
      error: "insufficient_funds",
    });
  });

  it("an unknown reference is reported, not guessed", async () => {
    const { provider } = makeProvider();
    expect(await provider.getTransactionStatus("REF-NOPE")).toMatchObject({ ok: false, error: "transaction_not_found" });
  });
});

describe("provider outage", () => {
  it("every operation reports unavailable and nothing is debited", async () => {
    const { provider } = makeProvider();
    const { authorisationId } = await approvedPayment(provider);
    provider.setAvailable(false);
    expect(await provider.submitTransaction("tx-1", authorisationId)).toMatchObject({ ok: false, error: "provider_unavailable" });
    expect(await provider.verifyRecipient({ phoneE164: AMA })).toMatchObject({ ok: false, error: "provider_unavailable" });

    provider.setAvailable(true);
    expect(await balanceOf(provider)).toBe(cedis(600));
  });

  it("test control: money arriving raises the balance", async () => {
    const provider = new MockProvider(DEMO_PROVIDERS[1]!);
    expect(provider.receive("telecel-cash-main", cedis(50))).toBe(cedis(650));
    expect(() => provider.receive("nope", cedis(1))).toThrow();
  });
});
