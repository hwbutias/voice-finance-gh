/**
 * The voice session against the real API server (ApiGateway): the same
 * conversation as the in-browser tests, but every step goes over HTTP and is
 * saved in the database.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, PauseRepository, RiskRepository, TransactionRepository, type Database } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiGateway } from "./gateway";
import type { TextAssistant } from "./assistant";
import { VoiceSession } from "./session";
import { MtnMomoProvider } from "../../../src/provider/mtn-momo.js";
import { FakeMomo } from "../../../tests/fake-momo.js";

const TOKEN = "test-token-0123456789abcdef0123456789";
let db: Database;
let server: Server;
let gateway: ApiGateway;

beforeEach(async () => {
  db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  gateway = new ApiGateway(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { Authorization: `Bearer ${TOKEN}` });
});

afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

const session = () => new VoiceSession({ delay: async () => {}, gateway });
const saved = (id: string) => new TransactionRepository(db).get(id);

describe("voice assistant over the API", () => {
  it("reaches the API; a server asking for sign-in (401) counts as reachable, a dead address doesn't", async () => {
    expect(await gateway.reachable()).toBe(true);
    // The hosted test site has no demo token: it answers 401 until the phone signs in.
    expect(await new ApiGateway(gateway["client"].baseUrl, { Authorization: "Bearer wrong" }).reachable()).toBe(true);
    expect(await new ApiGateway("http://127.0.0.1:9").reachable()).toBe(false);
  });

  it("'Send Ama 100 cedis': which Ama, confirm, approve on the provider, saved as successful", async () => {
    const s = session();
    await s.start("send-ama");
    expect(s.getState().options.map((o) => `${o.name} ${o.network}`)).toEqual(["Ama Mensah MTN", "Ama Boateng Telecel"]);
    await s.chooseRecipient("c1");
    // The server compared the routes (ROUTE-001).
    expect(s.getState().accounts.map((a) => [a.accountId, a.status, a.recommended])).toEqual([
      ["mtn-momo-main", "ok", true], ["telecel-cash-main", "ok", false], ["gcb-savings", "ok", false], ["at-money-main", "insufficient", false],
    ]);
    await s.chooseAccount("telecel-cash-main");
    expect(s.getState().prepared).toEqual({
      amount: cedis(100), fee: cedis(1), total: cedis(101), recipientName: "Ama Mensah", recipientMasked: "055 ••• 0487", network: "MTN", sourceName: "Telecel Cash", expectedName: null,
      risk: { level: "caution", signals: [{ code: "new_recipient" }], acknowledged: false },
      route: { how: "chosen", cheapest: false, usable: 3, arrival: "instant" }, cheaper: null,
    });
    const id = s.getState().transaction!.id;
    expect(saved(id)?.transaction.status).toBe("awaiting_confirmation");

    await s.confirm();
    expect(s.getState().phase).toBe("authentication");
    expect(s.getState().authorisation?.instructions).toContain("never asks for your PIN");

    await s.approve();
    expect(s.getState()).toMatchObject({ phase: "success", result: { status: "successful", retryAllowed: false } });
    expect(saved(id)?.transaction.status).toBe("successful");
  });

  it("changing the amount re-quotes on the server and needs a fresh confirmation", async () => {
    const s = session();
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    await s.changeAmount(cedis(200), "Make it 200");
    expect(s.getState()).toMatchObject({ phase: "prepared", changed: true, prepared: { amount: cedis(200), fee: cedis(2) } });
    expect(saved(s.getState().transaction!.id)?.transaction).toMatchObject({ status: "awaiting_confirmation", confirmedDetails: null });
  });

  it("declining on the provider's prompt is saved as failed, retry allowed", async () => {
    const s = session();
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    await s.confirm();
    await s.decline();
    expect(s.getState()).toMatchObject({ phase: "failure", result: { reason: "declined", retryAllowed: true } });
    expect(saved(s.getState().transaction!.id)?.transaction.status).toBe("failed");
  });

  it("a delayed payment: pending, then a status check after the network settles", async () => {
    const s = session();
    s.setNextOutcome("pending");
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    await s.confirm();
    await s.approve();
    expect(s.getState()).toMatchObject({ phase: "failure", result: { status: "pending", retryAllowed: false } });

    await s.simulateSettlement("successful");
    await s.checkStatus();
    expect(s.getState().phase).toBe("success");
    const id = s.getState().transaction!.id;
    expect(saved(id)?.transaction.status).toBe("successful");
    expect(new TransactionRepository(db).callbacks(id).map((c) => c.channel)).toEqual(["submit_response", "status_query"]);
  });

  it("the dossier uses only masked numbers from the API", async () => {
    const s = session();
    s.setNextOutcome("pending");
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    await s.confirm();
    await s.approve();
    const result = s.buildDossier();
    if (!result?.ok) throw new Error("expected a dossier");
    expect(result.dossier.source.accountMasked).toBe("020 ••• 0600");
    expect(result.dossier.destination.accountMasked).toBe("055 ••• 0487");
  });

  it("cancelling before submission is saved", async () => {
    const s = session();
    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    const id = s.getState().transaction!.id;
    s.cancel();
    await new Promise((r) => setTimeout(r, 50));
    expect(saved(id)?.transaction.status).toBe("cancelled");
  });

  it("if the server is down, the assistant says it couldn't reach it (not the provider), instead of hanging", async () => {
    const s = new VoiceSession({ delay: async () => {}, gateway: new ApiGateway("http://127.0.0.1:1", {}) });
    const errors = console.error;
    console.error = () => {};
    try {
      await s.start("unsaved-number");
      await s.chooseAccount("telecel-cash-main");
    } finally {
      console.error = errors;
    }
    expect(s.getState()).toMatchObject({ phase: "failure", result: { reason: "server_unreachable" } });
  });

  describe("scam warnings (FRAUD-001)", () => {
    // A typed request whose words sound like the "sent by mistake" scam. Only the pattern code goes to the server.
    const scamWords: TextAssistant = {
      kind: async () => "demo_rules",
      interpret: async () => ({
        ok: true,
        draft: {
          intent: "money_transfer", language: "en", currency: "GHS", amount_minor: 20000, source_account_id: "mtn-momo-main",
          recipient: { type: "phone_number", e164: "+233558800487", national: "0558800487" }, reference: null, missing_fields: [],
          requires_recipient_verification: true, requires_confirmation: true, requires_authentication: true, status: "draft",
        },
      }),
    };
    const words = "Send back the 200 cedis Kofi sent to me by mistake to 055 880 0487";

    it("the server's high warning blocks Confirm until it is acknowledged", async () => {
      const s = new VoiceSession({ delay: async () => {}, gateway, assistant: scamWords });
      await s.ask(words);
      expect(s.getState().prepared?.risk).toMatchObject({ level: "high", acknowledged: false });
      expect(s.getState().prepared?.risk?.signals.map((x) => x.code)).toContain("scam_words");
      const message = s.getState().messages.filter((m) => m.from === "assistant").at(-1);
      expect(message).toMatchObject({ message: { kind: "risk_warning" } });

      await s.confirm(); // not ticked: nothing happens
      expect(s.getState().phase).toBe("prepared");
      await s.confirm(true);
      expect(s.getState().phase).toBe("authentication");
      expect(new RiskRepository(db).get(s.getState().transaction!.id)?.acknowledgedAt).toBeTruthy();
    });

    it("'Report a scam' stops the payment on the server and keeps the report", async () => {
      const s = new VoiceSession({ delay: async () => {}, gateway, assistant: scamWords });
      await s.ask(words);
      const id = s.getState().transaction!.id;
      await s.reportScam();
      expect(s.getState().phase).toBe("ready");
      expect(s.getState().messages.filter((m) => m.from === "assistant").at(-1)).toMatchObject({ message: { kind: "scam_reported", stopped: true } });
      expect(saved(id)?.transaction.status).toBe("cancelled");
      expect(new RiskRepository(db).reports(DEMO_USER).map((r) => [r.transactionId, r.reason])).toEqual([[id, "scam_warning"]]);
    });
  });

  it("while sending is paused on the server, the assistant says so and points to Safety (FRAUD-001)", async () => {
    new PauseRepository(db).start(DEMO_USER, { kind: "self", reason: "user_request", endsAt: null }, new Date());
    const s = session();
    await s.start("send-ama");
    await s.chooseRecipient("c1");
    await s.chooseAccount("telecel-cash-main");
    expect(s.getState()).toMatchObject({ phase: "failure", result: { reason: "sending_paused", retryAllowed: false }, safetyHandoff: { report: false } });
  });
});

describe("voice assistant with a real provider prompt (MTN MoMo sandbox stand-in)", () => {
  let mtnServer: Server;
  let mtnGateway: ApiGateway;
  let fake: InstanceType<typeof FakeMomo>;
  beforeEach(async () => {
    const mdb = openDatabase();
    seedDemoData(mdb, new Date());
    fake = new FakeMomo();
    const momo = new MtnMomoProvider({
      baseUrl: "https://sandbox.momodeveloper.mtn.com",
      targetEnvironment: "sandbox",
      currency: "EUR",
      collection: { subscriptionKey: "col-sub", apiUser: "col-user", apiKey: "col-key" },
      disbursement: { subscriptionKey: "dis-sub", apiUser: "dis-user", apiKey: "dis-key" },
      fetch: fake.fetch,
    });
    const { handler } = createDevServer(mdb, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null), { live: { "mtn-momo-sandbox": momo } });
    mtnServer = await serve(handler, 0);
    mtnGateway = new ApiGateway(`http://127.0.0.1:${(mtnServer.address() as AddressInfo).port}`, { Authorization: `Bearer ${TOKEN}` });
  });
  afterEach(() => new Promise<void>((resolve) => mtnServer.close(() => resolve())));

  /** Add an MTN sandbox number through the API; returns the new account's ID. */
  const addMtn = async (number: string) => {
    const client = mtnGateway["client"];
    const started = await client.call<{ link: { id: string; status: string } }>("POST", "/accounts/link", { provider_id: "mtn-momo-sandbox", account_number: number });
    expect(started.ok && started.body.link.status).toBe("approved"); // MTN answers at once
    const done = await client.call<{ account: { id: string } }>("POST", `/accounts/links/${started.ok ? started.body.link.id : ""}/finish`);
    return done.ok ? done.body.account.id : "";
  };

  const toAuthentication = async (accountId: string) => {
    const s = new VoiceSession({ delay: async () => {}, gateway: mtnGateway });
    await s.start("send-ama");
    await s.chooseRecipient("c1");
    await s.chooseAccount(accountId);
    await s.confirm(true);
    expect(s.getState().phase).toBe("authentication");
    return s;
  };

  it("the sheet waits for approval on the phone: checking too early keeps waiting, and cancelling sends nothing", async () => {
    const s = await toAuthentication(await addMtn("46733123453")); // MTN's test number whose prompt is never answered
    expect(s.getState().authorisation).toMatchObject({ simulated: false, waiting: false, instructions: expect.stringMatching(/MTN MoMo will ask you to approve/) });
    await s.approve();
    expect(s.getState().phase).toBe("authentication");
    expect(s.getState().authorisation?.waiting).toBe(true);
    s.cancel();
    expect(s.getState().transaction?.status).toBe("cancelled");
    expect(fake.transfers.size).toBe(0);
  });

  it("once approved on the phone, 'I've approved it' sends the payment", async () => {
    const s = await toAuthentication(await addMtn("024 400 1250"));
    await s.approve();
    expect(s.getState().result).toMatchObject({ status: "successful" });
    expect(fake.transfers.size).toBe(1);
  });
});
