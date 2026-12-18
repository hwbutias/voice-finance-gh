import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cedis } from "../src/money.js";
import { openDatabase } from "../src/db/index.js";
import { sqliteMomoPaymentStore } from "../src/provider/momo-store.js";
import { MtnMomoProvider, referenceFor, type MtnMomoConfig } from "../src/provider/mtn-momo.js";
import { FakeMomo } from "./fake-momo.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const config = (mtn: FakeMomo, store: MtnMomoConfig["store"]): MtnMomoConfig => ({
  baseUrl: "https://sandbox.momodeveloper.mtn.com",
  targetEnvironment: "sandbox",
  currency: "EUR",
  collection: { subscriptionKey: "col-sub", apiUser: "col-user", apiKey: "col-key" },
  disbursement: { subscriptionKey: "dis-sub", apiUser: "dis-user", apiKey: "dis-key" },
  fetch: mtn.fetch,
  ...(store ? { store } : {}),
});

/** Start a payment (quote + MTN prompt) on one server, then "restart" with a fresh adapter on the same database. */
const startThenRestart = async (to: string) => {
  const dir = mkdtempSync(join(tmpdir(), "momo-store-"));
  dirs.push(dir);
  const file = join(dir, "app.db");
  const mtn = new FakeMomo();
  const before = new MtnMomoProvider(config(mtn, sqliteMomoPaymentStore(openDatabase(file))));
  const q = await before.quoteTransaction({ transactionId: "tx-r", sourceAccountId: "233244001250", amount: cedis(5), recipientPhoneE164: to });
  if (!q.ok) throw new Error(q.message);
  const a = await before.initiateAuthorisation({ transactionId: "tx-r", quoteId: q.value.quoteId });
  if (!a.ok) throw new Error(a.message);
  const after = new MtnMomoProvider(config(mtn, sqliteMomoPaymentStore(openDatabase(file))));
  return { mtn, after, authorisationId: a.value.authorisationId };
};

describe("MTN MoMo payments survive a server restart (kept in the database)", () => {
  it("a payment approved before a restart is paid out after it, once", async () => {
    const { mtn, after, authorisationId } = await startThenRestart("+233558800487");
    const r = await after.submitTransaction("tx-r", authorisationId);
    expect(r).toEqual({ ok: true, value: { providerReference: referenceFor("tx-r", "payout"), status: "successful" } });
    await after.submitTransaction("tx-r", authorisationId);
    expect(mtn.transfers.size).toBe(1);
  });

  it("a payout that fails after a restart is still refunded", async () => {
    const { mtn, after, authorisationId } = await startThenRestart("+46733123450");
    const r = await after.submitTransaction("tx-r", authorisationId);
    expect(r.ok && r.value.status).toBe("failed");
    expect(mtn.refunds.size).toBe(1);
  });

  it("without the database, a restart forgets the payment and says so (nothing is paid)", async () => {
    const mtn = new FakeMomo();
    const before = new MtnMomoProvider(config(mtn, undefined));
    const q = await before.quoteTransaction({ transactionId: "tx-m", sourceAccountId: "233244001250", amount: cedis(5), recipientPhoneE164: "+233558800487" });
    const a = q.ok ? await before.initiateAuthorisation({ transactionId: "tx-m", quoteId: q.value.quoteId }) : null;
    const after = new MtnMomoProvider(config(mtn, undefined));
    expect(await after.submitTransaction("tx-m", a?.ok ? a.value.authorisationId : "")).toMatchObject({ ok: false, error: "authorisation_not_found" });
    expect(mtn.transfers.size).toBe(0);
  });

  it("stores references and numbers only, and finds a payment by its payout reference", () => {
    const db = openDatabase();
    const store = sqliteMomoPaymentStore(db);
    const p = {
      transactionId: "tx-s",
      quote: { quoteId: "q", transactionId: "tx-s", amount: cedis(5), fee: cedis(0), total: cedis(5), expiresAt: "2026-12-18T10:00:00.000Z", arrival: "instant" as const },
      payerMsisdn: "233244001250",
      payeeMsisdn: "233558800487",
      collectRef: referenceFor("tx-s", "collect"),
      payoutRef: referenceFor("tx-s", "payout"),
      refundRef: referenceFor("tx-s", "refund"),
    };
    store.save(p);
    store.save(p); // saving again is harmless
    expect(store.get("tx-s")).toEqual(p);
    expect(store.getByPayout(p.payoutRef)).toEqual(p);
    expect(store.get("nope")).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) AS n FROM momo_payments").get()).toEqual({ n: 1 });
  });
});
