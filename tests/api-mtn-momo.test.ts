import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { momoConfigForDev } from "../src/provider/momo-sandbox.js";
import { MtnMomoProvider } from "../src/provider/mtn-momo.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { FakeMomo } from "./fake-momo.js";

const KEYS = { MOMO_COLLECTION_KEY: "col-sub", MOMO_DISBURSEMENT_KEY: "dis-sub" };

describe("MTN sandbox set-up from the two subscription keys", () => {
  it("creates the API users once, keeps them in a private file, and remakes them if the keys change", async () => {
    const mtn = new FakeMomo();
    const file = join(mkdtempSync(join(tmpdir(), "momo-")), ".env.momo");
    const first = await momoConfigForDev(KEYS, { file, fetch: mtn.fetch });
    expect(first).toMatchObject({ targetEnvironment: "sandbox", currency: "EUR", collection: { subscriptionKey: "col-sub", apiUser: mtn.users.collection[0], apiKey: mtn.users.collection[1] } });
    expect(mtn.provisioned).toBe(2);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).not.toContain("col-sub"); // the subscription keys stay where they were set

    const again = await momoConfigForDev(KEYS, { file, fetch: mtn.fetch });
    expect(mtn.provisioned).toBe(2);
    expect(again).toEqual(first);

    mtn.keys.collection = "col-sub-2";
    await momoConfigForDev({ ...KEYS, MOMO_COLLECTION_KEY: "col-sub-2" }, { file, fetch: mtn.fetch });
    expect(mtn.provisioned).toBe(4);
  });

  it("is off without both keys, and won't provision outside the sandbox", async () => {
    expect(await momoConfigForDev({ MOMO_COLLECTION_KEY: "x" })).toBeNull();
    await expect(momoConfigForDev({ ...KEYS, MOMO_TARGET_ENV: "mtnghana" })).rejects.toThrow(/issued/);
  });
});

describe("the app with the MTN sandbox connected", () => {
  let db: Database;
  let handler: Handler;
  let mtn: FakeMomo;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const request: ApiRequest = { method, path, query: {}, headers: { authorization: DEMO_USER, ...headers }, body };
    return (await handler(request)) as { status: number; body: any };
  };

  beforeEach(async () => {
    const clock = new Date();
    db = openDatabase();
    seedDemoData(db, clock);
    mtn = new FakeMomo();
    const momo = new MtnMomoProvider({
      baseUrl: "https://sandbox.momodeveloper.mtn.com",
      targetEnvironment: "sandbox",
      currency: "EUR",
      collection: { subscriptionKey: "col-sub", apiUser: "col-user", apiKey: "col-key" },
      disbursement: { subscriptionKey: "dis-sub", apiUser: "dis-user", apiKey: "dis-key" },
      fetch: mtn.fetch,
    });
    handler = createDevServer(db, (r) => r.headers.authorization ?? null, { live: { "mtn-momo-sandbox": momo } }).handler;
  });

  const addMtnAccount = async (number = "024 400 1250") => {
    const started = await call("POST", "/accounts/link", { provider_id: "mtn-momo-sandbox", account_number: number });
    expect(started.status).toBe(202);
    const done = await call("POST", `/accounts/links/${started.body.link.id}/finish`);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return done.body.account.id as string;
  };

  const send = async (accountId: string, phone: string, key: string) => {
    const p = await call("POST", "/transactions/prepare", { source_account_id: accountId, recipient_phone: phone, amount_minor: cedis(5) }, { "idempotency-key": key });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const c = await call("POST", `/transactions/${p.body.id}/confirm`, { amount_minor: p.body.amount_minor, fee_minor: p.body.fee_minor });
    expect(c.body.status).toBe("awaiting_authentication");
    const a = await call("POST", `/transactions/${p.body.id}/authorise`);
    return { prepared: p.body, authorised: a.body, id: p.body.id as string };
  };

  it("offers it under 'Add an account', marked as demo money", async () => {
    const r = await call("GET", "/accounts/manage");
    expect(r.body.providers).toContainEqual(expect.objectContaining({ id: "mtn-momo-sandbox", name: "MTN MoMo (sandbox)", demo: true }));
  });

  it("adds an MTN number and sends money: registered name, MTN's prompt, payout, reference", async () => {
    const accountId = await addMtnAccount();
    const { prepared, authorised, id } = await send(accountId, "055 880 0487", "key-mtn-0001");
    expect(prepared).toMatchObject({ fee_minor: 0, recipient: expect.objectContaining({ name: "Sand Box", network: "MTN" }) });
    expect(authorised.instructions).toMatch(/MTN MoMo will ask you to approve/);
    expect(authorised.instructions).toMatch(/Never share your PIN/);
    const done = await call("POST", `/transactions/${id}/submit`);
    expect(done.body).toMatchObject({ status: "successful", provider_reference: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    // Submitting again doesn't pay again.
    await call("POST", `/transactions/${id}/submit`);
    expect(mtn.transfers.size).toBe(1);
  });

  it("waits while the sender hasn't approved on their phone", async () => {
    const accountId = await addMtnAccount("46733123453"); // MTN test number: the prompt is never answered
    const { id } = await send(accountId, "055 880 0487", "key-mtn-0002");
    const r = await call("POST", `/transactions/${id}/submit`);
    expect(r.status).toBe(202);
    expect(r.body.waiting_for_approval).toBe(true);
    expect(mtn.transfers.size).toBe(0);
  });

  it("a declined prompt fails the payment and sends nothing", async () => {
    const accountId = await addMtnAccount("46733123451"); // MTN test number: always declines
    const { id } = await send(accountId, "055 880 0487", "key-mtn-0003");
    const r = await call("POST", `/transactions/${id}/submit`);
    expect(r.body.status).toBe("failed");
    expect(mtn.transfers.size).toBe(0);
  });
});
