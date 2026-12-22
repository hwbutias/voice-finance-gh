/**
 * The owner's own SMS phone (repository vf-sms-gateway): an Android phone with a SIM sends the
 * server's texts (sign-in codes) from its own number, instead of a paid SMS service.
 *
 *   GET  /gateway/sms/next     the phone collects up to 5 waiting texts (marked "claimed")
 *   POST /gateway/sms/result   { id, status: "sent" | "failed", error? }
 *
 * Both need `Authorization: Bearer <VF_SMS_GATEWAY_TOKEN>` (at least 32 characters), checked in
 * constant time. They answer only the phone; the site's password is not needed (see site.ts).
 *
 * A text is sent at most once: a claimed text is never handed out again. If the phone doesn't
 * report back in time, the text expires and sign-in says it couldn't send the code, so the person
 * asks for a new one. The text itself (a code) is wiped as soon as it is sent, failed or expired.
 */

import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { Router, badRequest, json, problem, type ApiRequest, type ApiResponse, type Handler } from "./http.js";
import type { SmsSender } from "./live.js";

export const GATEWAY_TOKEN_MIN = 32;
/** How long sign-in waits for the phone to say "sent". */
const WAIT_MS = 30_000;
/** A phone not heard from for this long counts as offline. */
const ONLINE_MS = 60_000;

type Clock = () => Date;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type GatewayOptions = { now?: Clock; waitMs?: number; pollMs?: number };

/** The SmsSender used by sign-in: queue the text, then wait for the phone's answer. */
export function gatewaySms(db: Database, options: GatewayOptions = {}): SmsSender {
  const now = options.now ?? (() => new Date());
  const waitMs = options.waitMs ?? WAIT_MS;
  const pollMs = options.pollMs ?? 250;
  const insert = db.prepare("INSERT INTO sms_gateway_outbox (id, to_e164, text, status, created_at) VALUES (?, ?, ?, 'pending', ?)");
  const read = db.prepare("SELECT status, error FROM sms_gateway_outbox WHERE id = ?");
  const expire = db.prepare("UPDATE sms_gateway_outbox SET status = 'expired', text = NULL, done_at = ? WHERE id = ? AND status IN ('pending', 'claimed')");
  return {
    name: "Own SMS phone",
    async send(toE164, text) {
      if (!/^\+233\d{9}$/.test(toE164)) throw new Error("Only Ghana numbers.");
      const id = randomUUID();
      insert.run(id, toE164, text, now().toISOString());
      const until = Date.now() + waitMs;
      for (;;) {
        const row = read.get(id) as { status: string; error: string | null } | undefined;
        if (row?.status === "sent") return;
        if (row?.status === "failed") throw new Error(`The SMS phone couldn't send it (${row.error ?? "no reason given"}).`);
        if (Date.now() >= until) {
          expire.run(now().toISOString(), id);
          // The phone may have answered in the last moment.
          if ((read.get(id) as { status: string }).status === "sent") return;
          throw new Error("The SMS phone didn't answer in time.");
        }
        await sleep(pollMs);
      }
    },
  };
}

export type GatewayStatus = { online: boolean; lastSeenAt: string | null; waiting: number };

/** For the admin portal and health checks: is the phone collecting texts? */
export function gatewayStatus(db: Database, now: Clock = () => new Date()): GatewayStatus {
  const phone = db.prepare("SELECT last_seen_at FROM sms_gateway_phone WHERE id = 1").get() as { last_seen_at: string } | undefined;
  const waiting = (db.prepare("SELECT COUNT(*) AS n FROM sms_gateway_outbox WHERE status = 'pending'").get() as { n: number }).n;
  const lastSeenAt = phone?.last_seen_at ?? null;
  return { online: lastSeenAt !== null && now().getTime() - Date.parse(lastSeenAt) < ONLINE_MS, lastSeenAt, waiting };
}

const Result = z.object({
  id: z.string().uuid(),
  status: z.enum(["sent", "failed"]),
  error: z.string().max(200).optional(),
});

/** The phone's side. Without a token (or one too short) the routes answer 404, as if absent. */
export function createSmsGatewayApi(db: Database, token: string | undefined, options: { now?: Clock } = {}): Handler {
  const now = options.now ?? (() => new Date());
  const expected = token && token.length >= GATEWAY_TOKEN_MIN ? createHash("sha256").update(token).digest() : null;
  const authorized = (request: ApiRequest) => {
    if (!expected) return false;
    const given = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
    return timingSafeEqual(createHash("sha256").update(given).digest(), expected);
  };
  const seen = db.prepare(
    `INSERT INTO sms_gateway_phone (id, last_seen_at, app_version) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET last_seen_at = excluded.last_seen_at, app_version = excluded.app_version`,
  );
  const stale = db.prepare("UPDATE sms_gateway_outbox SET status = 'expired', text = NULL, done_at = ? WHERE status = 'pending' AND created_at < ?");
  const tidy = db.prepare("DELETE FROM sms_gateway_outbox WHERE status IN ('sent', 'failed', 'expired') AND created_at < ?");
  const waiting = db.prepare("SELECT id, to_e164, text FROM sms_gateway_outbox WHERE status = 'pending' ORDER BY created_at LIMIT 5");
  const claim = db.prepare("UPDATE sms_gateway_outbox SET status = 'claimed', claimed_at = ? WHERE id = ? AND status = 'pending'");
  const finish = db.prepare("UPDATE sms_gateway_outbox SET status = ?, error = ?, text = NULL, done_at = ? WHERE id = ? AND status = 'claimed'");

  const guard =
    (handle: (request: ApiRequest) => Promise<ApiResponse>) =>
    async (request: ApiRequest) => {
      if (!expected) return problem(404, "not_found", "Not found.");
      if (!authorized(request)) return problem(401, "gateway_unauthorized", "This phone isn't paired with the server.");
      seen.run(now().toISOString(), (request.headers["x-gateway-version"] ?? "").slice(0, 20) || null);
      return handle(request);
    };

  return new Router()
    .add(
      "GET",
      "/gateway/sms/next",
      guard(async () => {
        const at = now();
        // Texts nobody collected for 2 minutes are stale (sign-in already gave up on them).
        stale.run(at.toISOString(), new Date(at.getTime() - 2 * 60_000).toISOString());
        tidy.run(new Date(at.getTime() - 24 * 60 * 60_000).toISOString());
        const rows = waiting.all() as { id: string; to_e164: string; text: string }[];
        const messages = rows.filter((r) => claim.run(at.toISOString(), r.id).changes === 1).map((r) => ({ id: r.id, to: r.to_e164, text: r.text }));
        return json(200, { messages });
      }),
    )
    .add(
      "POST",
      "/gateway/sms/result",
      guard(async (request) => {
        const body = Result.safeParse(request.body);
        if (!body.success) return badRequest(body.error.issues);
        const changed = finish.run(body.data.status, body.data.status === "failed" ? (body.data.error ?? "unknown").slice(0, 200) : null, now().toISOString(), body.data.id).changes;
        return json(200, { recorded: changed === 1 });
      }),
    )
    .handler();
}
