/**
 * Web push (decision 7 in docs/DECISIONS-NEEDED.md): alerts on a phone while the app is closed.
 *
 *   GET    /push/key             this server's public push key (the app needs it to subscribe)
 *   POST   /push/subscriptions   { endpoint, keys: { p256dh, auth }, language, hide_amounts }
 *   DELETE /push/subscriptions   { endpoint }   stop alerts on that phone
 *
 * Every new notification is sent to the user's subscribed phones, encrypted for each one
 * (RFC 8291, by the web-push library). The browser's push service only sees ciphertext.
 * When the user hides amounts, no amount is sent at all: alerts can show on a lock screen.
 * A subscription the push service says is gone (404/410) is deleted, and so is one whose phone
 * hasn't opened the app for 90 days (the app re-registers each time it opens; retention.ts).
 *
 * Keys: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY from the environment; without them (development)
 * a key pair is made once and kept in the database. VAPID_SUBJECT (an https URL or mailto:) names
 * who runs this server to push services; it defaults to the server's PUBLIC_URL.
 */
import { randomUUID } from "node:crypto";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { z } from "zod";
import type { StoredNotification } from "../notifications.js";
import type { Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type PushSubscriptionRecord = { endpoint: string; p256dh: string; auth: string; language: "en" | "tw"; hideAmounts: boolean };

/** Delivers one encrypted message; returns the push service's HTTP status. */
export type PushSender = (subscription: PushSubscriptionRecord, payload: string, vapid: VapidDetails) => Promise<number>;
export type VapidDetails = { subject: string; publicKey: string; privateKey: string };

export type PushDeps = {
  db: Database;
  authenticate: Authenticate;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
  sender?: PushSender;
};

/** web-push builds the encrypted body and signed headers; fetch sends them. */
export const fetchSender: PushSender = async (s, payload, vapid) => {
  const request = generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
    vapidDetails: vapid,
    TTL: 24 * 60 * 60,
    urgency: "high",
  });
  const res = await fetch(request.endpoint, { method: request.method, headers: request.headers as Record<string, string>, body: new Uint8Array(request.body as Buffer) });
  return res.status;
};

/** The server's push identity: from the environment, else made once and kept. */
export function vapidKeys(db: Database, env: NodeJS.ProcessEnv, now: Date): VapidDetails {
  const subject = env.VAPID_SUBJECT ?? env.PUBLIC_URL ?? "https://prototype.invalid";
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { subject, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  const row = db.prepare("SELECT public_key, private_key FROM server_keys WHERE name = 'vapid'").get() as { public_key: string; private_key: string } | undefined;
  if (row) return { subject, publicKey: row.public_key, privateKey: row.private_key };
  const made = generateVAPIDKeys();
  db.prepare("INSERT INTO server_keys (name, public_key, private_key, created_at) VALUES ('vapid', ?, ?, ?)").run(made.publicKey, made.privateKey, now.toISOString());
  return { subject, ...made };
}

/** What a push carries: the notice's kind and facts, minus amounts when they are hidden. */
export function pushPayload(notice: StoredNotification, s: Pick<PushSubscriptionRecord, "language" | "hideAmounts">): string {
  const data: Record<string, unknown> = { ...notice.data };
  if (s.hideAmounts) {
    delete data.amount_minor;
    // A reminder's words hold the amount: with amounts hidden, the lock screen says only "a reminder".
    delete data.request;
  }
  return JSON.stringify({ id: notice.id, kind: notice.kind, data, language: s.language, hide_amounts: s.hideAmounts });
}

const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).max(200);
const SubscribeBody = z.strictObject({
  endpoint: z
    .string()
    .url()
    .max(1000)
    .refine((u) => u.startsWith("https://") || /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u), "must be https"),
  keys: z.object({ p256dh: base64url, auth: base64url }),
  language: z.enum(["en", "tw"]).default("en"),
  hide_amounts: z.boolean().default(false),
});

export function createPushApi(deps: PushDeps): { handler: Handler; notify: (userId: string, notice: StoredNotification) => Promise<number>; settled: () => Promise<void> } {
  const now = deps.now ?? (() => new Date());
  const send = deps.sender ?? fetchSender;
  let vapid: VapidDetails | null = null;
  const keys = () => (vapid ??= vapidKeys(deps.db, deps.env ?? process.env, now()));
  const pending = new Set<Promise<unknown>>();
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add("GET", "/push/key", signed(async () => json(200, { public_key: keys().publicKey })));

  router.add(
    "POST",
    "/push/subscriptions",
    signed(async (request, _p, userId) => {
      const body = SubscribeBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const b = body.data;
      // The same phone signing in as someone else moves its alerts to them.
      deps.db
        .prepare(
          `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, language, hide_amounts, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
             language = excluded.language, hide_amounts = excluded.hide_amounts, last_seen_at = excluded.last_seen_at`,
        )
        .run(`push_${randomUUID()}`, userId, b.endpoint, b.keys.p256dh, b.keys.auth, b.language, b.hide_amounts ? 1 : 0, now().toISOString(), now().toISOString());
      return json(201, { subscribed: true });
    }),
  );

  router.add(
    "DELETE",
    "/push/subscriptions",
    signed(async (request, _p, userId) => {
      const body = z.strictObject({ endpoint: z.string().max(1000) }).safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const removed = Number(deps.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").run(body.data.endpoint, userId).changes);
      return removed ? json(200, { subscribed: false }) : problem(404, "not_found", "This phone isn't getting alerts.");
    }),
  );

  /** Send a new notice to each of the user's phones. Returns how many accepted it. */
  const notify = (userId: string, notice: StoredNotification): Promise<number> => {
    const rows = deps.db
      .prepare("SELECT endpoint, p256dh, auth, language, hide_amounts FROM push_subscriptions WHERE user_id = ?")
      .all(userId) as Array<{ endpoint: string; p256dh: string; auth: string; language: "en" | "tw"; hide_amounts: number }>;
    if (rows.length === 0) return Promise.resolve(0);
    const job = Promise.all(
      rows.map(async (r) => {
        const s: PushSubscriptionRecord = { endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, language: r.language, hideAmounts: r.hide_amounts === 1 };
        try {
          const status = await send(s, pushPayload(notice, s), keys());
          if (status === 404 || status === 410) deps.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(r.endpoint);
          return status >= 200 && status < 300 ? 1 : 0;
        } catch {
          return 0; // unreachable push service: the notice is still in the app
        }
      }),
    ).then((ok) => ok.reduce<number>((a, b) => a + b, 0));
    pending.add(job);
    void job.finally(() => pending.delete(job));
    return job;
  };

  return { handler: router.handler(), notify, settled: async () => void (await Promise.all([...pending])) };
}
