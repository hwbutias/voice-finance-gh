/**
 * App sign-in, prototype level (PRD AUTH-001, §32):
 *
 *   POST   /auth/register          { phone, language? }        send a one-time sign-in code
 *   POST   /auth/verify            { phone, code, device? }    check it; start a session on this device
 *   GET    /auth/sessions          your signed-in devices
 *   DELETE /auth/sessions/:id      sign a device out
 *   POST   /auth/sign-out          sign this device out
 *   POST   /auth/close-account     { confirm: "close_my_account" }: close the account (can't be undone)
 *
 * In development the code comes back in the response as `demo_code` and the app shows it,
 * clearly labelled. In real mode (live.ts) it goes by SMS only, to invited numbers only.
 *
 * Safety:
 *  - These are APP credentials only. Financial approval still happens on the
 *    provider's own prompt; no endpoint accepts a PIN or password.
 *  - Codes and session tokens are stored only as SHA-256 hashes; codes expire
 *    after 5 minutes and allow 5 tries; a new code can be sent every 30 seconds.
 *  - Asking for a new code doesn't reset the guessing: after LOCK_AFTER_WRONG wrong
 *    codes for a number within LOCK_WINDOW_MS, that number can't sign in for a while
 *    (existing sessions keep working). A number gets at most MAX_CODES_PER_DAY codes.
 *  - Sessions expire after 30 days and can be signed out from any device.
 *  - FRAUD-001: wrong codes and sign-ins are kept as security records; a
 *    sign-in on a new phone notifies the user (their other phones see it),
 *    and the payment checks treat that phone with more care for a day.
 */

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { closeAccount, NotificationRepository, SecurityRepository, type Database } from "../db/index.js";
import { maskPhone, normalizeGhanaPhone } from "../phone.js";
import { badRequest, json, problem, Router, signedIn, type ApiRequest, type Authenticate, type Handler } from "./http.js";

export const CODE_TTL_MS = 5 * 60_000;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_AFTER_MS = 30_000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
export const LOCK_AFTER_WRONG = 10;
export const LOCK_WINDOW_MS = 60 * 60_000;
export const MAX_CODES_PER_DAY = 10;
/** Per internet address, per 15 minutes: code requests and code checks (stops one machine trying many numbers). */
export const ADDRESS_WINDOW_MS = 15 * 60_000;
export const CODE_REQUESTS_PER_ADDRESS = 10;
export const CODE_CHECKS_PER_ADDRESS = 30;
/** Codes sent across all numbers in an hour (VF_MAX_CODES_PER_HOUR): a ceiling on SMS spending if the limits above are dodged. */
export const DEFAULT_MAX_CODES_PER_HOUR = 300;

export type AuthDeps = {
  db: Database;
  now?: () => Date;
  /** Six digits. Tests pass a fixed one. */
  newCode?: () => string;
  /** Development only: return the code in the response (no SMS provider yet). */
  revealCode?: boolean;
  /** Real mode: send the code by SMS. If sending fails, the code is withdrawn and the app is told. */
  sendCode?: (e164: string, code: string) => Promise<void>;
  /** Real mode: only these numbers may sign in (the invite list for the first trial). */
  allowPhone?: (e164: string) => boolean;
  /** Settings: VF_MAX_CODES_PER_HOUR. */
  env?: NodeJS.ProcessEnv;
};

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const tokenOf = (request: ApiRequest) => (request.headers.authorization ?? "").replace(/^Bearer /, "");

const RegisterBody = z.strictObject({ phone: z.string().min(1).max(30), language: z.enum(["en", "tw"]).optional() });
const VerifyBody = z.strictObject({
  phone: z.string().min(1).max(30),
  code: z.string().regex(/^\d{6}$/, "Six digits."),
  device: z.string().trim().min(1).max(60).optional(),
  language: z.enum(["en", "tw"]).optional(),
});
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);
const CloseBody = z.strictObject({ confirm: z.literal("close_my_account") });

/** The signed-in device (session) a request comes from, or null (e.g. a development token). */
export function sessionIdOf(db: Database, request: ApiRequest): string | null {
  const token = tokenOf(request);
  if (token.length < 32) return null;
  return (db.prepare("SELECT id FROM sessions WHERE token_hash = ?").get(sha256(token)) as { id: string } | undefined)?.id ?? null;
}

/** Who a session token belongs to, or null (unknown, expired or signed out). */
export function sessionAuthenticator(db: Database, now: () => Date = () => new Date()): Authenticate {
  return (request) => {
    const token = tokenOf(request);
    if (token.length < 32) return null;
    const row = db
      .prepare(
        "SELECT s.id, s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.closed_at IS NULL",
      )
      .get(sha256(token), now().toISOString()) as { id: string; user_id: string } | undefined;
    if (!row) return null;
    db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now().toISOString(), row.id);
    return row.user_id;
  };
}

export function createAuthApi(deps: AuthDeps, authenticate: Authenticate): Handler {
  const now = deps.now ?? (() => new Date());
  const newCode = deps.newCode ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0"));
  const db = deps.db;
  const signed = signedIn(authenticate);

  const currentSessionId = (request: ApiRequest) =>
    (db.prepare("SELECT id FROM sessions WHERE token_hash = ?").get(sha256(tokenOf(request))) as { id: string } | undefined)?.id ?? null;

  const since = (at: Date, ms: number) => new Date(at.getTime() - ms).toISOString();
  /** Wrong codes for this number lately, across every code sent to it. */
  const locked = (e164: string, at: Date) =>
    (db.prepare("SELECT COUNT(*) AS n FROM security_events WHERE phone_e164 = ? AND kind = 'code_wrong' AND at > ?").get(e164, since(at, LOCK_WINDOW_MS)) as { n: number }).n >=
    LOCK_AFTER_WRONG;
  const LOCKED = () => problem(429, "locked", "Too many wrong codes for this number. For your safety, try again in an hour.");

  // Per-address counters, kept in memory (they only need to last 15 minutes).
  const byAddress = new Map<string, number[]>();
  const addressOf = (request: ApiRequest) => (request.headers["x-forwarded-for"] ?? "").split(",")[0]!.trim() || null;
  /** Counts this request; true when the address is over `limit` in the window. Requests with no address aren't counted. */
  const overAddressLimit = (request: ApiRequest, kind: string, limit: number, at: Date) => {
    const address = addressOf(request);
    if (!address) return false;
    const key = `${kind}:${address}`;
    const recent = (byAddress.get(key) ?? []).filter((t) => at.getTime() - t < ADDRESS_WINDOW_MS);
    recent.push(at.getTime());
    byAddress.set(key, recent);
    if (byAddress.size > 50_000) for (const [k, v] of byAddress) if (at.getTime() - v[v.length - 1]! >= ADDRESS_WINDOW_MS) byAddress.delete(k);
    return recent.length > limit;
  };
  const SLOW_DOWN = () => problem(429, "too_many_requests", "Too many tries from this connection. Wait 15 minutes and try again.");
  const maxPerHour = Number(deps.env?.VF_MAX_CODES_PER_HOUR ?? DEFAULT_MAX_CODES_PER_HOUR) || DEFAULT_MAX_CODES_PER_HOUR;

  const router = new Router();

  router.add("POST", "/auth/register", async (request) => {
    if (overAddressLimit(request, "register", CODE_REQUESTS_PER_ADDRESS, now())) return SLOW_DOWN();
    const body = RegisterBody.safeParse(request.body);
    if (!body.success) return badRequest(body.error.issues);
    const phone = normalizeGhanaPhone(body.data.phone);
    if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.");
    const e164 = phone.phone.e164;
    const at = now();

    if (deps.allowPhone && !deps.allowPhone(e164)) return problem(403, "not_invited", "This number isn't on the invite list yet. Ask the team to add it.");
    if (locked(e164, at)) return LOCKED();
    const sentToday = (db.prepare("SELECT COUNT(*) AS n FROM sign_in_code_sends WHERE phone_e164 = ? AND at > ?").get(e164, since(at, 24 * 60 * 60_000)) as { n: number }).n;
    if (sentToday >= MAX_CODES_PER_DAY) return problem(429, "too_many_codes", "Too many codes for this number today. Try again tomorrow.");
    const previous = db.prepare("SELECT sent_at FROM sign_in_codes WHERE phone_e164 = ?").get(e164) as { sent_at: string } | undefined;
    if (previous && at.getTime() - Date.parse(previous.sent_at) < RESEND_AFTER_MS) {
      return problem(429, "wait_before_resending", "A code was sent a moment ago. Wait 30 seconds before asking again.");
    }
    const sentThisHour = (db.prepare("SELECT COUNT(*) AS n FROM sign_in_code_sends WHERE at > ?").get(since(at, 60 * 60_000)) as { n: number }).n;
    if (sentThisHour >= maxPerHour) return problem(503, "busy", "Sign-in is very busy right now. Please try again in a few minutes.");
    const code = newCode();
    const expiresAt = new Date(at.getTime() + CODE_TTL_MS).toISOString();
    db.prepare(
      `INSERT INTO sign_in_codes (phone_e164, code_hash, sent_at, expires_at, attempts) VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(phone_e164) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at, expires_at = excluded.expires_at, attempts = 0`,
    ).run(e164, sha256(`${e164}:${code}`), at.toISOString(), expiresAt);
    db.prepare("INSERT INTO sign_in_code_sends (phone_e164, at) VALUES (?, ?)").run(e164, at.toISOString());
    if (deps.sendCode) {
      try {
        await deps.sendCode(e164, code);
      } catch {
        // Not sent: withdraw it, so a code nobody received can't be guessed. The send still counts
        // towards the day's limit, so failures can't be used to send without limit.
        db.prepare("DELETE FROM sign_in_codes WHERE phone_e164 = ?").run(e164);
        return problem(502, "sms_failed", "We couldn't send the code just now. Please try again in a minute.");
      }
    }
    return json(202, { phone_masked: maskPhone(phone.phone), expires_at: expiresAt, ...(deps.revealCode ? { demo_code: code } : {}) });
  });

  router.add("POST", "/auth/verify", async (request) => {
    if (overAddressLimit(request, "verify", CODE_CHECKS_PER_ADDRESS, now())) return SLOW_DOWN();
    const body = VerifyBody.safeParse(request.body);
    if (!body.success) return badRequest(body.error.issues);
    const phone = normalizeGhanaPhone(body.data.phone);
    if (!phone.ok) return problem(400, "invalid_phone", "That doesn't look like a Ghana mobile number.");
    const e164 = phone.phone.e164;
    const at = now();

    const row = db.prepare("SELECT code_hash, expires_at, attempts FROM sign_in_codes WHERE phone_e164 = ?").get(e164) as
      | { code_hash: string; expires_at: string; attempts: number }
      | undefined;
    if (!row) return problem(404, "no_code", "Ask for a code first.");
    if (locked(e164, at)) return LOCKED();
    if (row.attempts >= MAX_CODE_ATTEMPTS) return problem(429, "too_many_attempts", "Too many tries. Ask for a new code.");
    if (row.expires_at <= at.toISOString()) return problem(410, "code_expired", "That code has expired. Ask for a new one.");
    if (!sameHash(row.code_hash, sha256(`${e164}:${body.data.code}`))) {
      db.prepare("UPDATE sign_in_codes SET attempts = attempts + 1 WHERE phone_e164 = ?").run(e164);
      new SecurityRepository(db).codeWrong(e164, at);
      const left = MAX_CODE_ATTEMPTS - row.attempts - 1;
      return problem(401, "code_wrong", "That code isn't right.", { attempts_left: left });
    }
    // A code works once.
    db.prepare("DELETE FROM sign_in_codes WHERE phone_e164 = ?").run(e164);

    // A closed account stays closed: the number starts a new account.
    let user = db.prepare("SELECT id FROM users WHERE phone_e164 = ? AND closed_at IS NULL").get(e164) as { id: string } | undefined;
    const newUser = !user;
    if (!user) {
      user = { id: `u_${randomUUID()}` };
      db.prepare("INSERT INTO users (id, display_name, preferred_language, created_at, phone_e164) VALUES (?, ?, ?, ?, ?)").run(
        user.id,
        "",
        body.data.language ?? "en",
        at.toISOString(),
        e164,
      );
    }
    const token = randomBytes(32).toString("base64url");
    const sessionId = `s_${randomUUID()}`;
    db.prepare(
      "INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(sessionId, user.id, sha256(token), body.data.device ?? "This device", at.toISOString(), at.toISOString(), new Date(at.getTime() + SESSION_TTL_MS).toISOString());
    new SecurityRepository(db).signedIn(user.id, e164, sessionId, at);
    // A sign-in on another phone: the user hears about it wherever they are signed in.
    const others = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND id <> ?").get(user.id, sessionId) as { n: number };
    if (others.n > 0) {
      new NotificationRepository(db).add(user.id, "security_sign_in", { device: body.data.device ?? "A phone" }, `sign_in:${sessionId}`, at);
    }
    return json(200, { token, session_id: sessionId, user: { id: user.id, phone_masked: maskPhone(phone.phone), new_user: newUser } });
  });

  router.add(
    "GET",
    "/auth/sessions",
    signed(async (request, _p, userId) => {
      const current = currentSessionId(request);
      const rows = db
        .prepare("SELECT id, device_label, created_at, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC")
        .all(userId, now().toISOString()) as Array<{ id: string; device_label: string; created_at: string; last_seen_at: string }>;
      return json(200, {
        sessions: rows.map((r) => ({ id: r.id, device: r.device_label, signed_in_at: r.created_at, last_seen_at: r.last_seen_at, current: r.id === current })),
      });
    }),
  );

  router.add(
    "DELETE",
    "/auth/sessions/:id",
    signed(async (request, { id }, userId) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      const changed = db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").run(now().toISOString(), id!, userId).changes;
      return changed === 1 ? json(200, { signed_out: true }) : problem(404, "not_found", "No such device.");
    }),
  );

  router.add(
    "POST",
    "/auth/sign-out",
    signed(async (request) => {
      const id = currentSessionId(request);
      if (id) db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now().toISOString(), id);
      return json(200, { signed_out: true });
    }),
  );

  router.add(
    "POST",
    "/auth/close-account",
    signed(async (request, _p, userId) => {
      if (!CloseBody.safeParse(request.body).success) {
        return problem(400, "confirmation_needed", 'Closing an account can\'t be undone. Send { "confirm": "close_my_account" }.');
      }
      // Only a phone signed in with its own number can close the account (not the development token).
      if (!currentSessionId(request)) return problem(403, "sign_in_needed", "Sign in with your phone number to close your account.");
      const result = closeAccount(db, userId, now());
      if (result.closed) return json(200, { closed: true, closed_at: result.closedAt });
      if (result.reason === "payments_in_progress") {
        return problem(409, "payments_in_progress", "A payment is still in progress. Wait until it has finished, then close the account.", {
          payments_in_progress: result.paymentsInProgress ?? 0,
        });
      }
      return problem(404, "not_found", "No open account.");
    }),
  );

  return router.handler();
}
