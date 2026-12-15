/** Automatic transfers under a standing approval (mandate) at the mock providers. */
import { beforeEach, describe, expect, it } from "vitest";
import { cedis, type Pesewas } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { calculateFee, MockProvider } from "../src/provider/mock.js";
import type { ProviderResult } from "../src/provider/types.js";

let clock = new Date("2026-12-15T10:00:00Z");
let providers: Record<string, MockProvider>;
const mtn = () => providers["mtn-momo"]!;
const gcb = () => providers["gcb-bank"]!;
const MTN_FEE = DEMO_PROVIDERS.find((p) => p.providerId === "mtn-momo")!.fee;

function value<T>(r: ProviderResult<T>): T {
  if (!r.ok) throw new Error(`${r.error}: ${r.message}`);
  return r.value;
}
const balance = async (p: MockProvider, id: string) => value(await p.getBalance(id)).available;

async function mandate(max = cedis(5_000), expiresAt = "2027-12-15T10:00:00Z") {
  return value(await mtn().createMandate({ sourceAccountId: "mtn-momo-main", maxAmountPerDebit: max, expiresAt })).mandateId;
}
const debit = (mandateId: string, amount: Pesewas, overrides: Record<string, unknown> = {}) =>
  mtn().debitUnderMandate({
    mandateId,
    transactionId: "sweep-1",
    sourceAccountId: "mtn-momo-main",
    amount,
    fee: calculateFee(amount, MTN_FEE),
    destination: { providerId: "gcb-bank", accountId: "gcb-savings" },
    ...overrides,
  });

beforeEach(() => {
  clock = new Date("2026-12-15T10:00:00Z");
  providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider({ ...c, now: () => clock })]));
  for (const p of Object.values(providers)) p.connect(providers);
});

describe("debitUnderMandate", () => {
  it("moves the amount to the destination; the source pays amount + fee", async () => {
    const id = await mandate();
    const mtnBefore = await balance(mtn(), "mtn-momo-main");
    const gcbBefore = await balance(gcb(), "gcb-savings");
    const r = value(await debit(id, cedis(200)));
    expect(r.status).toBe("successful");
    expect(await balance(mtn(), "mtn-momo-main")).toBe(mtnBefore - cedis(200) - calculateFee(cedis(200), MTN_FEE));
    expect(await balance(gcb(), "gcb-savings")).toBe(gcbBefore + cedis(200));
  });

  it("never debits twice for the same transaction", async () => {
    const id = await mandate();
    const first = value(await debit(id, cedis(200)));
    const before = await balance(mtn(), "mtn-momo-main");
    const again = value(await debit(id, cedis(200)));
    expect(again.providerReference).toBe(first.providerReference);
    expect(await balance(mtn(), "mtn-momo-main")).toBe(before);
  });

  it("refuses: unknown or revoked mandate, expired, over the ceiling, wrong fee, too little money", async () => {
    expect(await debit("NOPE", cedis(10))).toMatchObject({ ok: false, error: "mandate_not_found" });
    const revoked = await mandate();
    await mtn().revokeMandate(revoked);
    expect(await debit(revoked, cedis(10))).toMatchObject({ ok: false, error: "mandate_not_found" });

    const id = await mandate(cedis(500), "2026-12-15T11:00:00Z");
    expect(await debit(id, cedis(501))).toMatchObject({ ok: false, error: "mandate_limit_exceeded" });
    expect(await debit(id, cedis(100), { fee: 1 })).toMatchObject({ ok: false, error: "fee_changed" });
    expect(await debit(id, cedis(100), { destination: { providerId: "gcb-bank", accountId: "nope" } })).toMatchObject({ ok: false, error: "account_not_found" });

    const big = await mandate(cedis(100_000));
    expect(await debit(big, cedis(50_000))).toMatchObject({ ok: false, error: "insufficient_funds" });

    clock = new Date("2026-12-15T11:00:00Z");
    expect(await debit(id, cedis(100))).toMatchObject({ ok: false, error: "mandate_expired" });
  });

  it("a mandate belongs to one account", async () => {
    const id = await mandate();
    expect(await debit(id, cedis(10), { sourceAccountId: "someone-else" })).toMatchObject({ ok: false, error: "mandate_not_found" });
  });

  it("providers without mandate support refuse", async () => {
    const telecel = providers["telecel-cash"]!;
    expect(await telecel.debitUnderMandate({ mandateId: "X", transactionId: "t", sourceAccountId: "telecel-cash-main", amount: cedis(1), fee: cedis(1), destination: { providerId: "gcb-bank", accountId: "gcb-savings" } }))
      .toMatchObject({ ok: false, error: "unsupported_capability" });
  });

  it("pending: debited but not delivered until it settles; delivered once", async () => {
    const id = await mandate();
    mtn().queueOutcome("pending");
    const gcbBefore = await balance(gcb(), "gcb-savings");
    const r = value(await debit(id, cedis(200)));
    expect(r.status).toBe("pending");
    expect(await balance(gcb(), "gcb-savings")).toBe(gcbBefore);
    mtn().settle(r.providerReference, "successful");
    expect(await balance(gcb(), "gcb-savings")).toBe(gcbBefore + cedis(200));
    expect(value(await mtn().getTransactionStatus(r.providerReference)).status).toBe("successful");
  });

  it("pending that fails: the source is refunded and nothing arrives", async () => {
    const id = await mandate();
    mtn().queueOutcome("pending");
    const mtnBefore = await balance(mtn(), "mtn-momo-main");
    const gcbBefore = await balance(gcb(), "gcb-savings");
    const r = value(await debit(id, cedis(200)));
    mtn().settle(r.providerReference, "failed");
    expect(await balance(mtn(), "mtn-momo-main")).toBe(mtnBefore);
    expect(await balance(gcb(), "gcb-savings")).toBe(gcbBefore);
  });
});
