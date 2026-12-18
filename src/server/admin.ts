/**
 * Admin portal API (PRD ADMIN-001), part 1:
 *
 *   POST /admin/auth/start              { email }            send a staff sign-in code
 *   POST /admin/auth/verify             { email, code }      check it; start an 8-hour staff session
 *   POST /admin/auth/sign-out
 *   GET  /admin/me                      who is signed in, their role and what it allows
 *   GET  /admin/overview                platform totals (counts only)
 *   GET  /admin/reviews?status=open|reviewed
 *   GET  /admin/reviews/:id             one flag, with the customer's safety picture
 *   POST /admin/reviews/:id/decision    { outcome, note }    record a decision, once
 *   GET  /admin/audit?before=           the staff audit trail, newest first
 *   GET  /admin/staff                   who has staff access
 *
 * Part 2, read-only monitoring:
 *   GET  /admin/payments?status=&kind=&attention=1   payments, newest first (masked)
 *   GET  /admin/payments/:id            its history and the provider's updates
 *   GET  /admin/reconciliation?day=YYYY-MM-DD        totals per provider, and disagreements
 *   GET  /admin/customers?q=            find a customer by phone number or customer ID
 *   GET  /admin/customers/:id           one customer (masked): accounts, devices, rules, payments
 *   GET  /admin/agents                  agents' cash, floats and reconciliation
 *   GET  /admin/automation              rules run, skipped and failed (last 7 days)
 *
 * Part 3a:
 *   GET  /admin/cases?status=&disputes=1   customers' problem reports and disputes
 *   GET  /admin/cases/:id               one case, its notes and the payment (masked)
 *   POST /admin/cases/:id/notes         { body }                       add a note
 *   POST /admin/cases/:id/status        { status }                     open, in progress, waiting on provider
 *   POST /admin/cases/:id/assign        { to: "me" | null }            take a case, or let it go
 *   POST /admin/cases/:id/resolve       { resolution, reason }         close it (once)
 *   GET  /admin/analytics?days=         what the assistant understood, and feature use (counts only)
 *   GET  /admin/health                  database, server and providers
 *
 * Part 3b:
 *   GET  /admin/flags                   feature switches and their history
 *   POST /admin/flags/:key              { on, reason }                 switch one (locked ones can't be)
 *   GET  /admin/notices                 service notices
 *   POST /admin/notices                 { title_en, body_en, title_tw?, body_tw?, provider_id?, days }   a draft
 *   POST /admin/notices/:id/publish     someone other than the author publishes it
 *   POST /admin/notices/:id/withdraw    { reason }
 *   GET  /admin/compliance              the register, and consents and mandates (counts)
 *   POST /admin/compliance/:key         { status, note }               record progress on an item
 *   GET  /admin/compliance/report?from=&to=   counts for a period (no names or numbers)
 *   POST /admin/staff                   { email, name, role, reason }  add a staff member
 *   POST /admin/staff/:id/role          { role, reason }
 *   POST /admin/staff/:id/disable       { reason }                     ends their sessions at once
 *   POST /admin/staff/:id/enable        { reason }
 *
 * Safety (PRD §25, §28: least privilege, no arbitrary customer transfers or
 * credential access):
 *  - Staff sign in separately from customers. A customer token is never a
 *    staff token, and a staff token opens nothing in the customer API.
 *  - Each role gets only the permissions in src/admin/roles.ts; others get 403.
 *  - There is no endpoint that moves money, changes a payment, reads or resets a
 *    PIN, password or provider credential, or acts as a customer.
 *  - Customer phone numbers and recipients are masked.
 *  - Everything staff open or decide, and every refusal and failed sign-in, is
 *    written to an append-only audit trail.
 *  - No identity provider is chosen yet, so the sign-in code comes back in the
 *    response in development (labelled). Production needs single sign-on with
 *    a second factor.
 */

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { COMPLIANCE_ITEM_KEYS, COMPLIANCE_STATUSES, FEATURE_FLAG_KEYS, noticeProblem } from "../admin/controls.js";
import { can, permissionsOf, REVIEW_OUTCOMES, STAFF_ROLES, type Permission } from "../admin/roles.js";
import { AdminQueries, ComplianceRecords, FeatureFlags, ServiceNotices, StaffAdmin, assistantAnalytics, featureUseSummary, AuditRepository, CASE_RESOLUTIONS, CASE_STATUSES, MonitoringQueries, SupportCases, systemHealth, ReviewRepository, StaffRepository, TRANSACTION_STATUSES_FOR_ADMIN, type Database, type PaymentKind, type Staff } from "../db/index.js";
import { badRequest, json, problem, Router, type ApiRequest, type ApiResponse, type Handler } from "./http.js";

export const STAFF_CODE_TTL_MS = 5 * 60_000;
export const STAFF_MAX_ATTEMPTS = 5;
export const STAFF_RESEND_MS = 30_000;
export const STAFF_SESSION_MS = 8 * 60 * 60_000;
export const STAFF_LOCK_AFTER_WRONG = 10;
export const STAFF_LOCK_WINDOW_MS = 60 * 60_000;

export type AdminDeps = { db: Database; now?: () => Date; newCode?: () => string; revealCode?: boolean };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const tokenOf = (request: ApiRequest) => (request.headers.authorization ?? "").replace(/^Bearer /, "");

const StartBody = z.strictObject({ email: z.email().max(120) });
const VerifyBody = z.strictObject({ email: z.email().max(120), code: z.string().regex(/^\d{6}$/, "Six digits.") });
const DecisionBody = z.strictObject({ outcome: z.enum(REVIEW_OUTCOMES), note: z.string().trim().min(5, "Say why, in a few words.").max(500) });
const PaymentQuery = z.strictObject({
  status: z.enum(TRANSACTION_STATUSES_FOR_ADMIN).optional(),
  kind: z.enum(["transfer", "bank", "bill", "cash", "automatic"]).optional(),
  attention: z.enum(["0", "1"]).optional(),
});
const NoteBody = z.strictObject({ body: z.string().trim().min(2).max(1000) });
const StatusBody = z.strictObject({ status: z.enum(CASE_STATUSES.filter((x) => x !== "resolved") as ["open", "in_progress", "waiting_on_provider"]) });
const AssignBody = z.strictObject({ to: z.union([z.literal("me"), z.null()]) });
const ResolveBody = z.strictObject({ resolution: z.enum(CASE_RESOLUTIONS), reason: z.string().trim().min(5, "Say what happened, in a few words.").max(500) });
/** Staff never need a customer's PIN, password or code: refuse notes that look like one. */
const looksLikeSecret = (text: string) => /\b\d{4,6}\b/.test(text) && /\b(pin|otp|password|passcode|code)\b/i.test(text);
const EmptyBody = z.union([z.undefined(), z.strictObject({})]);
const Reason = z.string().trim().min(5, "Say why, in a few words.").max(500);
const FlagBody = z.strictObject({ on: z.boolean(), reason: Reason });
const NoticeBody = z
  .strictObject({
    title_en: z.string().trim().min(3).max(80),
    body_en: z.string().trim().min(10).max(400),
    title_tw: z.string().trim().min(3).max(80).optional(),
    body_tw: z.string().trim().min(10).max(400).optional(),
    provider_id: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
    days: z.number().int().min(1).max(14),
  })
  .refine((b) => (b.title_tw === undefined) === (b.body_tw === undefined), { message: "Give both the Twi title and the Twi text, or neither.", path: ["title_tw"] });
const WithdrawBody = z.strictObject({ reason: Reason });
const ComplianceBody = z.strictObject({ status: z.enum(COMPLIANCE_STATUSES), note: z.string().trim().min(5, "Say what was done and where the evidence is.").max(1000) });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ReportQuery = z.strictObject({ from: Day, to: Day });
const AddStaffBody = z.strictObject({ email: z.email().max(120), name: z.string().trim().min(1).max(80), role: z.enum(STAFF_ROLES), reason: Reason });
const RoleBody = z.strictObject({ role: z.enum(STAFF_ROLES), reason: Reason });
const ReasonBody = z.strictObject({ reason: Reason });

const staffView = (s: Staff) => ({ id: s.id, name: s.name, email: s.email, role: s.role, permissions: permissionsOf(s.role) });

export function createAdminApi(deps: AdminDeps): Handler {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const newCode = deps.newCode ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0"));
  const staff = new StaffRepository(db);
  const audit = new AuditRepository(db);
  const queries = new AdminQueries(db);
  const reviews = new ReviewRepository(db);
  const monitoring = new MonitoringQueries(db);
  const cases = new SupportCases(db);
  const flags = new FeatureFlags(db);
  const notices = new ServiceNotices(db);
  const compliance = new ComplianceRecords(db);
  const staffAdmin = new StaffAdmin(db);
  const router = new Router();

  /** The staff member a request comes from, or null. Only staff sessions count. */
  const staffOf = (request: ApiRequest): { staff: Staff; sessionId: string } | null => {
    const token = tokenOf(request);
    if (token.length < 32) return null;
    const row = db.prepare("SELECT id, staff_id FROM staff_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?").get(sha256(token), now().toISOString()) as
      | { id: string; staff_id: string }
      | undefined;
    const member = row ? staff.byId(row.staff_id) : null;
    return row && member && member.disabledAt === null ? { staff: member, sessionId: row.id } : null;
  };

  /** A route only staff with this permission may use; a refusal is audited. */
  const allowed =
    (permission: Permission | null, action: string, handle: (request: ApiRequest, params: Record<string, string>, who: Staff, sessionId: string) => Promise<ApiResponse>) =>
    async (request: ApiRequest, params: Record<string, string>) => {
      const who = staffOf(request);
      if (!who) return problem(401, "staff_unauthenticated", "Sign in to the admin portal first.");
      if (permission && !can(who.staff.role, permission)) {
        audit.record({ staffId: who.staff.id, action, outcome: "denied", subjectId: params.id ?? null, detail: { permission } }, now());
        return problem(403, "not_permitted", "Your role doesn't allow this.");
      }
      return handle(request, params, who.staff, who.sessionId);
    };

  /** Wrong staff codes in the last hour, across every code sent (a new code doesn't reset it). */
  const staffLocked = (staffId: string, at: Date) =>
    (
      db
        .prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE staff_id = ? AND action = 'sign_in.verify' AND outcome = 'failed' AND json_extract(detail, '$.reason') = 'wrong_code' AND at > ?")
        .get(staffId, new Date(at.getTime() - STAFF_LOCK_WINDOW_MS).toISOString()) as { n: number }
    ).n >= STAFF_LOCK_AFTER_WRONG;

  router.add("POST", "/admin/auth/start", async (request) => {
    const body = StartBody.safeParse(request.body);
    if (!body.success) return badRequest(body.error.issues);
    const email = body.data.email.toLowerCase();
    const member = staff.byEmail(email);
    const at = now();
    // The same answer whether or not the email is staff, so it can't be used to find staff.
    if (!member) {
      audit.record({ staffId: null, action: "sign_in.start", outcome: "failed", detail: { reason: "unknown_email" } }, at);
      return json(200, { sent: true });
    }
    if (staffLocked(member.id, at)) {
      audit.record({ staffId: member.id, action: "sign_in.start", outcome: "failed", detail: { reason: "locked" } }, at);
      return json(200, { sent: true });
    }
    const last = db.prepare("SELECT sent_at FROM staff_codes WHERE email = ?").get(email) as { sent_at: string } | undefined;
    // Too soon: the earlier code still works. Same answer as for anyone, so it can't reveal who is staff.
    if (last && at.getTime() - Date.parse(last.sent_at) < STAFF_RESEND_MS) return json(200, { sent: true });
    const code = newCode();
    db.prepare(
      `INSERT INTO staff_codes (email, code_hash, sent_at, expires_at, attempts) VALUES (?, ?, ?, ?, 0)
       ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at, expires_at = excluded.expires_at, attempts = 0`,
    ).run(email, sha256(`${email}:${code}`), at.toISOString(), new Date(at.getTime() + STAFF_CODE_TTL_MS).toISOString());
    audit.record({ staffId: member.id, action: "sign_in.start", outcome: "ok" }, at);
    return json(200, { sent: true, ...(deps.revealCode ? { demo_code: code } : {}) });
  });

  router.add("POST", "/admin/auth/verify", async (request) => {
    const body = VerifyBody.safeParse(request.body);
    if (!body.success) return badRequest(body.error.issues);
    const email = body.data.email.toLowerCase();
    const at = now();
    const member = staff.byEmail(email);
    const row = db.prepare("SELECT code_hash, expires_at, attempts FROM staff_codes WHERE email = ?").get(email) as
      | { code_hash: string; expires_at: string; attempts: number }
      | undefined;
    const fail = (status: number, error: string, message: string, reason: string) => {
      audit.record({ staffId: member?.id ?? null, action: "sign_in.verify", outcome: "failed", detail: { reason } }, at);
      return problem(status, error, message);
    };
    if (!member || !row) return fail(401, "code_wrong", "That code isn't right.", "no_code");
    if (staffLocked(member.id, at)) return fail(429, "too_many_attempts", "Too many wrong codes. Try again in an hour.", "locked");
    if (row.attempts >= STAFF_MAX_ATTEMPTS) return fail(429, "too_many_attempts", "Too many tries. Ask for a new code.", "too_many_attempts");
    if (row.expires_at <= at.toISOString()) return fail(410, "code_expired", "That code has expired. Ask for a new one.", "expired");
    if (!sameHash(row.code_hash, sha256(`${email}:${body.data.code}`))) {
      db.prepare("UPDATE staff_codes SET attempts = attempts + 1 WHERE email = ?").run(email);
      return fail(401, "code_wrong", "That code isn't right.", "wrong_code");
    }
    db.prepare("DELETE FROM staff_codes WHERE email = ?").run(email);
    const token = randomBytes(32).toString("base64url");
    const sessionId = `SS-${randomUUID()}`;
    db.prepare("INSERT INTO staff_sessions (id, staff_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(
      sessionId,
      member.id,
      sha256(token),
      at.toISOString(),
      new Date(at.getTime() + STAFF_SESSION_MS).toISOString(),
    );
    audit.record({ staffId: member.id, action: "sign_in.verify", outcome: "ok", subjectId: sessionId }, at);
    return json(200, { token, expires_at: new Date(at.getTime() + STAFF_SESSION_MS).toISOString(), staff: staffView(member) });
  });

  router.add(
    "POST",
    "/admin/auth/sign-out",
    allowed(null, "sign_out", async (request, _p, who, sessionId) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "This request takes no body.");
      db.prepare("UPDATE staff_sessions SET revoked_at = ? WHERE id = ?").run(now().toISOString(), sessionId);
      audit.record({ staffId: who.id, action: "sign_out", outcome: "ok", subjectId: sessionId }, now());
      return json(200, { signed_out: true });
    }),
  );

  router.add("GET", "/admin/me", allowed(null, "me", async (_r, _p, who) => json(200, { staff: staffView(who) })));

  router.add(
    "GET",
    "/admin/overview",
    allowed("overview.view", "overview.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "overview.view", outcome: "ok" }, now());
      return json(200, { overview: queries.overview(now()), demo: true });
    }),
  );

  router.add(
    "GET",
    "/admin/reviews",
    allowed("reviews.view", "reviews.list", async (request, _p, who) => {
      const status = request.query.status === "reviewed" ? "reviewed" : "open";
      const items = queries.reviews(status);
      audit.record({ staffId: who.id, action: "reviews.list", outcome: "ok", detail: { status, count: items.length } }, now());
      return json(200, { items });
    }),
  );

  router.add(
    "GET",
    "/admin/reviews/:id",
    allowed("reviews.view", "reviews.view", async (_r, params, who) => {
      const detail = queries.review(params.id!, now());
      if (!detail) return problem(404, "not_found", "No such review.");
      audit.record({ staffId: who.id, action: "reviews.view", outcome: "ok", subjectId: detail.id, userId: detail.customer.id }, now());
      return json(200, { review: detail });
    }),
  );

  router.add(
    "POST",
    "/admin/reviews/:id/decision",
    allowed("reviews.decide", "reviews.decide", async (request, params, who) => {
      const body = DecisionBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const flag = queries.flag(params.id!);
      if (!flag) return problem(404, "not_found", "No such review.");
      const at = now();
      if (flag.reviewed_at) return problem(409, "already_reviewed", "This was already decided. A decision can't be changed.");
      if (body.data.outcome === "pause_lifted" && flag.kind !== "automatic_pause") return problem(400, "invalid_outcome", "Only an automatic pause can be lifted.");
      if (!reviews.review(flag.id, body.data.outcome, at)) {
        audit.record({ staffId: who.id, action: "reviews.decide", outcome: "failed", subjectId: flag.id, userId: flag.user_id }, at);
        return problem(409, "not_decided", "The decision couldn't be recorded. Reload and try again.");
      }
      audit.record({ staffId: who.id, action: "reviews.decide", outcome: "ok", subjectId: flag.id, userId: flag.user_id, detail: { decision: body.data.outcome, note: body.data.note } }, at);
      return json(200, { review: queries.review(flag.id, at) });
    }),
  );

  router.add(
    "GET",
    "/admin/audit",
    allowed("audit.view", "audit.view", async (request, _p, who) => {
      const before = Number(request.query.before);
      const entries = audit.list(100, Number.isSafeInteger(before) && before > 0 ? before : undefined);
      audit.record({ staffId: who.id, action: "audit.view", outcome: "ok" }, now());
      return json(200, { entries });
    }),
  );

  router.add(
    "GET",
    "/admin/staff",
    allowed("staff.view", "staff.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "staff.view", outcome: "ok" }, now());
      return json(200, staffList());
    }),
  );

  router.add(
    "GET",
    "/admin/payments",
    allowed("payments.view", "payments.list", async (request, _p, who) => {
      const q = PaymentQuery.safeParse(request.query);
      if (!q.success) return badRequest(q.error.issues);
      const items = monitoring.payments(
        { ...(q.data.status ? { status: q.data.status } : {}), ...(q.data.kind ? { kind: q.data.kind as PaymentKind } : {}), attention: q.data.attention === "1" },
        now(),
      );
      audit.record({ staffId: who.id, action: "payments.list", outcome: "ok", detail: { ...q.data, count: items.length } }, now());
      return json(200, { items });
    }),
  );

  router.add(
    "GET",
    "/admin/payments/:id",
    allowed("payments.view", "payments.view", async (_r, params, who) => {
      const payment = monitoring.payment(params.id!, now());
      if (!payment) return problem(404, "not_found", "No such payment.");
      audit.record({ staffId: who.id, action: "payments.view", outcome: "ok", subjectId: payment.id, userId: payment.customer.id }, now());
      return json(200, { payment });
    }),
  );

  router.add(
    "GET",
    "/admin/reconciliation",
    allowed("reconciliation.view", "reconciliation.view", async (request, _p, who) => {
      const day = request.query.day ?? now().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return problem(400, "invalid_request", "The day is YYYY-MM-DD.");
      audit.record({ staffId: who.id, action: "reconciliation.view", outcome: "ok", detail: { day } }, now());
      return json(200, { reconciliation: monitoring.reconciliation(day, now()) });
    }),
  );

  router.add(
    "GET",
    "/admin/customers",
    allowed("customers.view", "customers.search", async (request, _p, who) => {
      const q = (request.query.q ?? "").slice(0, 60);
      if (q.trim().length < 3) return problem(400, "query_required", "Search by a phone number or customer ID.");
      const items = monitoring.findCustomers(q);
      // What was searched for is kept masked in the audit trail too.
      audit.record({ staffId: who.id, action: "customers.search", outcome: "ok", detail: { query: q.length > 4 ? `••• ${q.slice(-4)}` : "•••", count: items.length } }, now());
      return json(200, { items });
    }),
  );

  router.add(
    "GET",
    "/admin/customers/:id",
    allowed("customers.view", "customers.view", async (_r, params, who) => {
      const customer = monitoring.customer(params.id!, now());
      if (!customer) return problem(404, "not_found", "No such customer.");
      audit.record({ staffId: who.id, action: "customers.view", outcome: "ok", subjectId: customer.id, userId: customer.id }, now());
      return json(200, { customer });
    }),
  );

  router.add(
    "GET",
    "/admin/agents",
    allowed("agents.view", "agents.list", async (_r, _p, who) => {
      const items = monitoring.agents();
      audit.record({ staffId: who.id, action: "agents.list", outcome: "ok", detail: { count: items.length } }, now());
      return json(200, { items });
    }),
  );

  router.add(
    "GET",
    "/admin/automation",
    allowed("automation.view", "automation.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "automation.view", outcome: "ok" }, now());
      return json(200, { automation: monitoring.automation(now()) });
    }),
  );

  const caseRoute = (action: string, handle: (request: ApiRequest, id: string, who: Staff) => Promise<ApiResponse>) =>
    allowed("cases.manage", action, async (request, params, who) => {
      const row = cases.row(params.id!);
      if (!row) return problem(404, "not_found", "No such case.");
      if (row.status === "resolved") return problem(409, "case_resolved", "This case is resolved and closed. It can't be changed.");
      const response = await handle(request, row.id, who);
      if (response.status < 300) audit.record({ staffId: who.id, action, outcome: "ok", subjectId: row.id, userId: row.user_id, detail: (request.body as Record<string, unknown>) ?? {} }, now());
      return response;
    });

  router.add(
    "GET",
    "/admin/cases",
    allowed("cases.view", "cases.list", async (request, _p, who) => {
      const status = request.query.status;
      if (status && status !== "unresolved" && !(CASE_STATUSES as readonly string[]).includes(status)) return problem(400, "invalid_request", "Unknown status.");
      const items = cases.list({ ...(status ? { status: status as "unresolved" } : {}), disputesOnly: request.query.disputes === "1" });
      audit.record({ staffId: who.id, action: "cases.list", outcome: "ok", detail: { status: status ?? "all", count: items.length } }, now());
      return json(200, { items, counts: cases.counts() });
    }),
  );

  router.add(
    "GET",
    "/admin/cases/:id",
    allowed("cases.view", "cases.view", async (_r, params, who) => {
      const c = cases.get(params.id!, now());
      if (!c) return problem(404, "not_found", "No such case.");
      audit.record({ staffId: who.id, action: "cases.view", outcome: "ok", subjectId: c.id, userId: c.customer.id }, now());
      return json(200, { case: c });
    }),
  );

  router.add(
    "POST",
    "/admin/cases/:id/notes",
    caseRoute("cases.note", async (request, id, who) => {
      const body = NoteBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      if (looksLikeSecret(body.data.body)) return problem(400, "looks_like_secret", "Don't write a customer's PIN, password or code here. We never need it.");
      cases.addNote(id, who.id, body.data.body, now());
      return json(201, { case: cases.get(id, now()) });
    }),
  );

  router.add(
    "POST",
    "/admin/cases/:id/status",
    caseRoute("cases.status", async (request, id, who) => {
      const body = StatusBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      cases.setStatus(id, who.id, body.data.status, now());
      return json(200, { case: cases.get(id, now()) });
    }),
  );

  router.add(
    "POST",
    "/admin/cases/:id/assign",
    caseRoute("cases.assign", async (request, id, who) => {
      const body = AssignBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      cases.assign(id, who.id, body.data.to === "me" ? { id: who.id, name: who.name } : null, now());
      return json(200, { case: cases.get(id, now()) });
    }),
  );

  router.add(
    "POST",
    "/admin/cases/:id/resolve",
    caseRoute("cases.resolve", async (request, id, who) => {
      const body = ResolveBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      if (looksLikeSecret(body.data.reason)) return problem(400, "looks_like_secret", "Don't write a customer's PIN, password or code here. We never need it.");
      cases.resolve(id, who.id, body.data.resolution, body.data.reason, now());
      return json(200, { case: cases.get(id, now()) });
    }),
  );

  router.add(
    "GET",
    "/admin/analytics",
    allowed("analytics.view", "analytics.view", async (request, _p, who) => {
      const days = Number(request.query.days ?? 30);
      if (![7, 30, 90].includes(days)) return problem(400, "invalid_request", "Days is 7, 30 or 90.");
      audit.record({ staffId: who.id, action: "analytics.view", outcome: "ok", detail: { days } }, now());
      return json(200, { analytics: assistantAnalytics(db, now(), days), featureUse: featureUseSummary(db, now(), days) });
    }),
  );

  router.add(
    "GET",
    "/admin/health",
    allowed("health.view", "health.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "health.view", outcome: "ok" }, now());
      return json(200, { health: systemHealth(db, now()) });
    }),
  );

  // --- Part 3b: feature switches -------------------------------------------------
  router.add(
    "GET",
    "/admin/flags",
    allowed("flags.view", "flags.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "flags.view", outcome: "ok" }, now());
      return json(200, { flags: flags.list(), history: flags.history() });
    }),
  );
  router.add(
    "POST",
    "/admin/flags/:id",
    allowed("flags.manage", "flags.set", async (request, { id }, who) => {
      const key = FEATURE_FLAG_KEYS.find((k) => k === id);
      if (!key) return problem(404, "not_found", "No such feature switch.");
      const body = FlagBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = flags.set(key, body.data.on, body.data.reason, who.id, now());
      if (result === "locked") {
        audit.record({ staffId: who.id, action: "flags.set", outcome: "denied", subjectId: key, detail: { on: body.data.on, reason: "locked" } }, now());
        return problem(409, "locked", "This feature can't be switched on until its requirements are met.");
      }
      if (result === "unchanged") return problem(409, "unchanged", body.data.on ? "It's already on." : "It's already off.");
      audit.record({ staffId: who.id, action: "flags.set", outcome: "ok", subjectId: key, detail: { on: body.data.on, reason: body.data.reason } }, now());
      return json(200, { flags: flags.list(), history: flags.history() });
    }),
  );

  // --- Part 3b: service notices --------------------------------------------------
  const knownProviders = () => (db.prepare("SELECT DISTINCT provider_id FROM financial_accounts").all() as Array<{ provider_id: string }>).map((r) => r.provider_id);
  router.add(
    "GET",
    "/admin/notices",
    allowed("notices.view", "notices.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "notices.view", outcome: "ok" }, now());
      return json(200, { notices: notices.list(now()), providers: knownProviders().sort() });
    }),
  );
  router.add(
    "POST",
    "/admin/notices",
    allowed("notices.manage", "notices.create", async (request, _p, who) => {
      const body = NoticeBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const b = body.data;
      const words = [b.title_en, b.body_en, b.title_tw ?? "", b.body_tw ?? ""].join(" \n ");
      const issue = noticeProblem(words);
      if (issue === "has_link") return problem(400, "has_link", "A notice can't contain a link: scammers copy official messages. Tell customers where to look in the app instead.");
      if (issue === "has_phone_number") return problem(400, "has_phone_number", "A notice can't contain a phone number or short code: scammers copy official messages.");
      if (looksLikeSecret(words)) return problem(400, "looks_like_secret", "A notice must never ask for a PIN, password or code.");
      if (b.provider_id && !knownProviders().includes(b.provider_id)) return problem(400, "unknown_provider", "No customer has an account with that provider.");
      const notice = notices.create({ titleEn: b.title_en, bodyEn: b.body_en, titleTw: b.title_tw ?? null, bodyTw: b.body_tw ?? null, providerId: b.provider_id ?? null, days: b.days }, who.id, now());
      audit.record({ staffId: who.id, action: "notices.create", outcome: "ok", subjectId: notice.id, detail: { provider_id: b.provider_id ?? null, days: b.days } }, now());
      return json(201, { notice });
    }),
  );
  router.add(
    "POST",
    "/admin/notices/:id/publish",
    allowed("notices.manage", "notices.publish", async (request, { id }, who) => {
      if (!EmptyBody.safeParse(request.body).success) return problem(400, "invalid_request", "No body expected.");
      const result = notices.publish(id!, who.id, now());
      if (result === "not_found") return problem(404, "not_found", "No such notice.");
      if (result === "not_draft") return problem(409, "not_draft", "Only a draft can be published.");
      if (result === "same_person") {
        audit.record({ staffId: who.id, action: "notices.publish", outcome: "denied", subjectId: id!, detail: { reason: "same_person" } }, now());
        return problem(403, "same_person", "Someone other than the author has to check and publish a notice.");
      }
      audit.record({ staffId: who.id, action: "notices.publish", outcome: "ok", subjectId: id! }, now());
      return json(200, { notice: notices.get(id!, now()) });
    }),
  );
  router.add(
    "POST",
    "/admin/notices/:id/withdraw",
    allowed("notices.manage", "notices.withdraw", async (request, { id }, who) => {
      const body = WithdrawBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = notices.withdraw(id!, who.id, now());
      if (result === "not_found") return problem(404, "not_found", "No such notice.");
      if (result === "closed") return problem(409, "closed", "This notice has already ended or been withdrawn.");
      audit.record({ staffId: who.id, action: "notices.withdraw", outcome: "ok", subjectId: id!, detail: { reason: body.data.reason } }, now());
      return json(200, { notice: notices.get(id!, now()) });
    }),
  );

  // --- Part 3b: compliance --------------------------------------------------------
  router.add(
    "GET",
    "/admin/compliance",
    allowed("compliance.view", "compliance.view", async (_r, _p, who) => {
      audit.record({ staffId: who.id, action: "compliance.view", outcome: "ok" }, now());
      return json(200, { register: compliance.register(), consents: compliance.consents(now()) });
    }),
  );
  router.add(
    "GET",
    "/admin/compliance/report",
    allowed("compliance.view", "compliance.report", async (request, _p, who) => {
      const query = ReportQuery.safeParse(request.query);
      if (!query.success) return badRequest(query.error.issues);
      const { from, to } = query.data;
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
      if (!(days >= 1 && days <= 366)) return problem(400, "invalid_period", "Choose a period of 1 to 366 days.");
      audit.record({ staffId: who.id, action: "compliance.report", outcome: "ok", detail: { from, to } }, now());
      return json(200, { report: compliance.report(from, to) });
    }),
  );
  router.add(
    "POST",
    "/admin/compliance/:id",
    allowed("compliance.manage", "compliance.update", async (request, { id }, who) => {
      const key = COMPLIANCE_ITEM_KEYS.find((k) => k === id);
      if (!key) return problem(404, "not_found", "No such register item.");
      const body = ComplianceBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      if (looksLikeSecret(body.data.note)) return problem(400, "looks_like_secret", "Don't write a PIN, password or code here.");
      compliance.update(key, body.data.status, body.data.note, who.id, now());
      audit.record({ staffId: who.id, action: "compliance.update", outcome: "ok", subjectId: key, detail: { status: body.data.status } }, now());
      return json(200, { register: compliance.register() });
    }),
  );

  // --- Part 3b: staff management (super admin) ------------------------------------
  const staffList = () => ({ staff: staff.list().map((s) => ({ ...staffView(s), disabled_at: s.disabledAt })), history: staffAdmin.history() });
  const staffRefusal = (result: string) =>
    result === "not_found"
      ? problem(404, "not_found", "No such staff member.")
      : result === "yourself"
        ? problem(409, "yourself", "You can't change your own access; ask another super admin.")
        : result === "last_super_admin"
          ? problem(409, "last_super_admin", "There must always be at least one active super admin.")
          : result === "disabled"
            ? problem(409, "disabled", "Re-enable this person first.")
            : problem(409, "unchanged", "Nothing to change.");
  router.add(
    "POST",
    "/admin/staff",
    allowed("staff.manage", "staff.add", async (request, _p, who) => {
      const body = AddStaffBody.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = staffAdmin.add({ email: body.data.email, name: body.data.name, role: body.data.role }, body.data.reason, who.id, now());
      if (!result.ok) return problem(409, "email_taken", "Someone already has staff access with that email (they may be disabled).");
      audit.record({ staffId: who.id, action: "staff.add", outcome: "ok", subjectId: result.id, detail: { role: body.data.role, reason: body.data.reason } }, now());
      return json(201, staffList());
    }),
  );
  const staffChange = (action: string, run: (id: string, body: { reason: string; role?: (typeof STAFF_ROLES)[number] }, by: string) => string, schema: z.ZodType<{ reason: string; role?: (typeof STAFF_ROLES)[number] }>) =>
    allowed("staff.manage", action, async (request, { id }, who) => {
      const body = schema.safeParse(request.body);
      if (!body.success) return badRequest(body.error.issues);
      const result = run(id!, body.data, who.id);
      if (result !== "ok") {
        audit.record({ staffId: who.id, action, outcome: "denied", subjectId: id!, detail: { reason: result } }, now());
        return staffRefusal(result);
      }
      audit.record({ staffId: who.id, action, outcome: "ok", subjectId: id!, detail: { ...(body.data.role ? { role: body.data.role } : {}), reason: body.data.reason } }, now());
      return json(200, staffList());
    });
  router.add("POST", "/admin/staff/:id/role", staffChange("staff.role", (id, b, by) => staffAdmin.setRole(id, b.role!, b.reason, by, now()), RoleBody));
  router.add("POST", "/admin/staff/:id/disable", staffChange("staff.disable", (id, b, by) => staffAdmin.disable(id, b.reason, by, now()), ReasonBody));
  router.add("POST", "/admin/staff/:id/enable", staffChange("staff.enable", (id, b, by) => staffAdmin.enable(id, b.reason, by, now()), ReasonBody));

  return router.handler();
}

/** Fictional staff for development: one per role. */
export const DEMO_STAFF = [
  { email: "super.admin@staff.demo", name: "Yaw Boateng", role: "super_admin" },
  { email: "operations@staff.demo", name: "Efua Mensah", role: "operations" },
  { email: "compliance@staff.demo", name: "Kwabena Owusu", role: "compliance" },
  { email: "fraud.analyst@staff.demo", name: "Abena Darko", role: "fraud_analyst" },
  { email: "support@staff.demo", name: "Kojo Asare", role: "support" },
  { email: "finance@staff.demo", name: "Adwoa Frimpong", role: "finance" },
  { email: "technical@staff.demo", name: "Nana Addo", role: "technical" },
  { email: "auditor@staff.demo", name: "Esi Quaye", role: "auditor" },
] as const;

export function seedDemoStaff(db: Database, at: Date): void {
  const repo = new StaffRepository(db);
  // A demo member a super admin disabled stays disabled (and isn't added twice).
  for (const s of DEMO_STAFF) if (!db.prepare("SELECT 1 FROM staff WHERE email = ?").get(s.email)) repo.add(s, at);
}
