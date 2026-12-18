/** Web push (decision 7): new notices reach subscribed phones, encrypted for each phone only. */
import { createECDH, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { pushPayload, vapidKeys } from "../src/server/push.js";

const ece = createRequire(import.meta.url)("http_ece") as { decrypt: (body: Buffer, opts: Record<string, unknown>) => Buffer };

let db: Database;
let handler: Handler;
let settled: () => Promise<void>;
let pushService: Server;
let base: string;
/** What the stand-in push service received, and what it answers. */
let received: Array<{ path: string; headers: IncomingMessage["headers"]; body: Buffer }>;
let answer = 201;

const call = async (method: string, path: string, body?: unknown) =>
  (await handler({ method, path, query: {}, headers: { authorization: DEMO_USER }, body } as ApiRequest)) as { status: number; body: any };

/** A phone's push subscription: its own key pair and secret, as a browser makes them. */
function phone(name: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: { endpoint: `${base}/send/${name}`, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } },
    read: (body: Buffer) => JSON.parse(ece.decrypt(body, { version: "aes128gcm", privateKey: ecdh, authSecret: auth.toString("base64url") }).toString("utf8")),
  };
}

beforeEach(async () => {
  received = [];
  answer = 201;
  pushService = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      received.push({ path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(answer).end();
    });
  });
  await new Promise<void>((r) => pushService.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(pushService.address() as AddressInfo).port}`;
  db = openDatabase();
  seedDemoData(db, new Date());
  const server = createDevServer(db, (r) => r.headers.authorization ?? null, { env: { PUBLIC_URL: "https://app.example.test" } });
  handler = server.handler;
  settled = server.pushSettled;
});
afterEach(() => new Promise<void>((r) => pushService.close(() => r())));

/** Money arrives in the demo MTN account: a "Money received" notice is created. */
const moneyArrives = async () => {
  await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: 30000 });
  await settled();
};

describe("web push", () => {
  it("gives the app this server's public key, the same every time", async () => {
    const a = await call("GET", "/push/key");
    expect(a.body.public_key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect((await call("GET", "/push/key")).body.public_key).toBe(a.body.public_key);
  });

  it("sends a new notice to the phone, encrypted so only that phone can read it, signed by this server", async () => {
    const p = phone("one");
    expect((await call("POST", "/push/subscriptions", { ...p.subscription, language: "en" })).status).toBe(201);
    await moneyArrives();
    expect(received).toHaveLength(1);
    const msg = received[0]!;
    expect(msg.path).toBe("/send/one");
    expect(msg.headers["content-encoding"]).toBe("aes128gcm");
    expect(msg.headers.authorization).toMatch(/^vapid t=.+, k=.+$/);
    expect(msg.body.toString("utf8")).not.toContain("money_received"); // ciphertext only
    expect(p.read(msg.body)).toMatchObject({ kind: "money_received", data: { amount_minor: 30000 }, language: "en", hide_amounts: false });
  });

  it("sends no amount at all when the user hides amounts (alerts can show on a lock screen)", async () => {
    const p = phone("hidden");
    await call("POST", "/push/subscriptions", { ...p.subscription, language: "tw", hide_amounts: true });
    await moneyArrives();
    const payload = p.read(received[0]!.body);
    expect(payload).toMatchObject({ kind: "money_received", language: "tw", hide_amounts: true });
    expect(payload.data).not.toHaveProperty("amount_minor");
  });

  it("notes when the phone last opened the app, so phones unused for 90 days can be removed", async () => {
    const p = phone("seen");
    await call("POST", "/push/subscriptions", { ...p.subscription, language: "en" });
    const seen = () => (db.prepare("SELECT last_seen_at FROM push_subscriptions WHERE endpoint = ?").get(p.subscription.endpoint) as { last_seen_at: string }).last_seen_at;
    expect(Date.now() - Date.parse(seen())).toBeLessThan(60_000);
    db.prepare("UPDATE push_subscriptions SET last_seen_at = '2026-01-01T00:00:00.000Z'").run();
    await call("POST", "/push/subscriptions", { ...p.subscription, language: "en" }); // the app opens again
    expect(Date.now() - Date.parse(seen())).toBeLessThan(60_000);
    expect(db.prepare("SELECT count(*) AS n FROM push_subscriptions").get()).toEqual({ n: 1 });
  });

  it("forgets a phone the push service says is gone, and stops when the user turns alerts off", async () => {
    const gone = phone("gone");
    await call("POST", "/push/subscriptions", gone.subscription);
    answer = 410;
    await moneyArrives();
    answer = 201;
    await moneyArrives();
    expect(received.map((r) => r.path)).toEqual(["/send/gone"]); // not tried again

    const p = phone("off");
    await call("POST", "/push/subscriptions", p.subscription);
    expect((await call("DELETE", "/push/subscriptions", { endpoint: p.subscription.endpoint })).status).toBe(200);
    await moneyArrives();
    expect(received).toHaveLength(1);
  });

  it("refuses an endpoint that isn't https, bad keys, and anything extra", async () => {
    const p = phone("x");
    expect((await call("POST", "/push/subscriptions", { ...p.subscription, endpoint: "http://evil.example/push" })).status).toBe(400);
    expect((await call("POST", "/push/subscriptions", { ...p.subscription, keys: { p256dh: "not base64!", auth: "x" } })).status).toBe(400);
    expect((await call("POST", "/push/subscriptions", { ...p.subscription, pin: "1234" })).status).toBe(400);
    expect((await handler({ method: "GET", path: "/push/key", query: {}, headers: {}, body: undefined } as ApiRequest)).status).toBe(401);
  });

  it("a push service that can't be reached doesn't break anything: the notice is still in the app", async () => {
    await call("POST", "/push/subscriptions", { ...phone("down").subscription, endpoint: "http://127.0.0.1:1/send/down" });
    await moneyArrives();
    expect((await call("GET", "/notifications")).body.items[0].kind).toBe("money_received");
  });
});

describe("keys and payload", () => {
  it("uses keys from the environment when set, else makes one pair and keeps it", () => {
    const now = new Date();
    expect(vapidKeys(db, { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:ops@example.test" }, now)).toEqual({ subject: "mailto:ops@example.test", publicKey: "pub", privateKey: "priv" });
    const made = vapidKeys(db, {}, now);
    expect(vapidKeys(db, {}, now)).toEqual(made);
    expect(made.subject).toBe("https://prototype.invalid");
  });

  it("strips the amount only when hidden", () => {
    const notice = { id: "n1", kind: "payment_succeeded" as const, data: { amount_minor: 500, counterparty: "Ama" }, createdAt: "", readAt: null };
    expect(JSON.parse(pushPayload(notice, { language: "en", hideAmounts: false })).data).toEqual({ amount_minor: 500, counterparty: "Ama" });
    expect(JSON.parse(pushPayload(notice, { language: "en", hideAmounts: true })).data).toEqual({ counterparty: "Ama" });
  });
});
