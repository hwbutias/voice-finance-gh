import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { createLiveApi, liveServicesFromEnv } from "../src/server/live.js";
import { createSmsGatewayApi, gatewaySms, gatewayStatus } from "../src/server/sms-gateway.js";

const TOKEN = "k".repeat(40);
let db: Database;
let api: Handler;

const req = (method: string, path: string, body?: unknown, token: string | null = TOKEN): ApiRequest => ({
  method,
  path,
  query: {},
  headers: token === null ? {} : { authorization: `Bearer ${token}`, "x-gateway-version": "1.0.0" },
  body,
});

/** What the phone does: collect texts, then report each one. */
async function phoneSends(status: "sent" | "failed" = "sent") {
  const next = await api(req("GET", "/gateway/sms/next"));
  const messages = (next.body as { messages: { id: string; to: string; text: string }[] }).messages;
  for (const m of messages) await api(req("POST", "/gateway/sms/result", { id: m.id, status, ...(status === "failed" ? { error: "no signal" } : {}) }));
  return messages;
}

beforeEach(() => {
  db = openDatabase();
  api = createSmsGatewayApi(db, TOKEN);
});

describe("the owner's SMS phone", () => {
  it("sends a queued text and sign-in hears 'sent'", async () => {
    const sending = gatewaySms(db, { pollMs: 5 }).send("+233244001250", "Your Voice Finance code is 123456.");
    await new Promise((r) => setTimeout(r, 20));
    const got = await phoneSends();
    expect(got).toEqual([{ id: expect.any(String), to: "+233244001250", text: "Your Voice Finance code is 123456." }]);
    await expect(sending).resolves.toBeUndefined();
    // The code is wiped once it's sent.
    expect(db.prepare("SELECT text, status FROM sms_gateway_outbox").all()).toEqual([{ text: null, status: "sent" }]);
  });

  it("a failure on the phone fails the send, so sign-in withdraws the code", async () => {
    const sending = gatewaySms(db, { pollMs: 5 }).send("+233244001250", "code 1");
    await new Promise((r) => setTimeout(r, 20));
    await phoneSends("failed");
    await expect(sending).rejects.toThrow(/no signal/);
  });

  it("no answer in time: the text expires and is never handed out late", async () => {
    await expect(gatewaySms(db, { pollMs: 5, waitMs: 30 }).send("+233244001250", "code 2")).rejects.toThrow(/didn't answer/);
    expect(await phoneSends()).toEqual([]);
    expect(db.prepare("SELECT text, status FROM sms_gateway_outbox").get()).toEqual({ text: null, status: "expired" });
  });

  it("each text goes to the phone once, even if it asks twice", async () => {
    void gatewaySms(db, { pollMs: 5, waitMs: 200 }).send("+233244001250", "once").catch(() => {});
    await new Promise((r) => setTimeout(r, 10));
    const first = await api(req("GET", "/gateway/sms/next"));
    const second = await api(req("GET", "/gateway/sms/next"));
    expect((first.body as { messages: unknown[] }).messages).toHaveLength(1);
    expect((second.body as { messages: unknown[] }).messages).toHaveLength(0);
  });

  it("only the paired phone gets in; without a key the routes don't exist", async () => {
    expect((await api(req("GET", "/gateway/sms/next", undefined, null))).status).toBe(401);
    expect((await api(req("GET", "/gateway/sms/next", undefined, "x".repeat(40)))).status).toBe(401);
    expect((await createSmsGatewayApi(db, undefined)(req("GET", "/gateway/sms/next"))).status).toBe(404);
    expect((await createSmsGatewayApi(db, "short")(req("GET", "/gateway/sms/next"))).status).toBe(404);
  });

  it("knows whether the phone is collecting", async () => {
    expect(gatewayStatus(db).online).toBe(false);
    await api(req("GET", "/gateway/sms/next"));
    expect(gatewayStatus(db)).toMatchObject({ online: true, waiting: 0 });
  });

  it("refuses numbers outside Ghana", async () => {
    await expect(gatewaySms(db).send("+15550001111", "x")).rejects.toThrow(/Ghana/);
  });
});

describe("chosen from the environment", () => {
  it("is used when no paid SMS service is set, with a long enough key", async () => {
    expect((await liveServicesFromEnv({ VF_SMS_GATEWAY_TOKEN: TOKEN }, db)).sms?.name).toBe("Own SMS phone");
    expect((await liveServicesFromEnv({ VF_SMS_GATEWAY_TOKEN: "short" }, db)).problems?.join(" ")).toMatch(/at least 32/);
    expect((await liveServicesFromEnv({ VF_SMS_GATEWAY_TOKEN: TOKEN, ARKESEL_API_KEY: "a", ARKESEL_SENDER: "VFinance" }, db)).sms?.name).not.toBe("Own SMS phone");
  });

  it("real-mode sign-in texts the code through the phone, and stops showing it on screen", async () => {
    const env = { VF_PRELAUNCH: "1", SITE_PASSWORD: "a-long-site-password", VF_SMS_GATEWAY_TOKEN: TOKEN, PUBLIC_URL: "https://pay.example.com" };
    const services = await liveServicesFromEnv(env, db);
    const live = createLiveApi(db, sessionAuthenticator(db), services, { env }).handler;
    const asking = live(req("POST", "/auth/register", { phone: "0244001250" }, null));
    let messages: { id: string; text: string }[] = [];
    for (let i = 0; i < 40 && messages.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 50));
      messages = ((await live(req("GET", "/gateway/sms/next"))).body as { messages: typeof messages }).messages;
      for (const m of messages) await live(req("POST", "/gateway/sms/result", { id: m.id, status: "sent" }));
    }
    const answer = await asking;
    expect(answer.status).toBeLessThan(300);
    expect(JSON.stringify(answer.body)).not.toMatch(/\d{6}/); // not shown on screen
    expect(messages[0]!.text).toMatch(/^Your Voice Finance code is \d{6}\./);
    expect(messages[0]!.text.endsWith("#" + /(\d{6})/.exec(messages[0]!.text)![1])).toBe(true);
  });
});
