/** Notifications (§41, TXN-08, AUTO "history and notifications"): stored once, the user's own only. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, NotificationRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { paymentNotice } from "../src/notifications.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

const clock = new Date("2026-12-16T10:00:00Z");
let db: Database;
let handler: Handler;
let keys = 0;

const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, user: string | null = DEMO_USER) =>
  (await handler({ method, path, query: {}, headers: { ...(user ? { authorization: user } : {}), ...extra }, body } as ApiRequest)) as { status: number; body: any };
const key = () => ({ "idempotency-key": `ntf-key-${String(++keys).padStart(4, "0")}` });
const list = async () => (await call("GET", "/notifications")).body as { items: any[]; unread: number };

/** A transfer to Ama, approved on the provider and submitted with the given outcome. */
async function pay(outcome: "successful" | "failed" | "pending") {
  const prepared = await call("POST", "/transactions/prepare", { source_account_id: "telecel-cash-main", recipient_phone: "0558800487", amount_minor: cedis(20) }, key());
  const id = prepared.body.id as string;
  await call("POST", `/transactions/${id}/confirm`, { amount_minor: cedis(20), fee_minor: prepared.body.fee_minor });
  await call("POST", `/transactions/${id}/authorise`);
  await call("POST", `/dev/transactions/${id}/approve`);
  await call("POST", `/dev/transactions/${id}/next-outcome`, { outcome });
  await call("POST", `/transactions/${id}/submit`);
  return id;
}

beforeEach(() => {
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

describe("which payment statuses notify", () => {
  it("only final and delayed ones; automatic transfers are worded as rules", () => {
    expect(paymentNotice("successful", false)).toBe("payment_succeeded");
    expect(paymentNotice("successful", true)).toBe("rule_moved");
    expect(paymentNotice("failed", true)).toBe("rule_failed");
    expect(paymentNotice("unknown", false)).toBe("payment_delayed");
    expect(paymentNotice("submitted", false)).toBeNull();
    expect(paymentNotice("awaiting_confirmation", false)).toBeNull();
  });
});

describe("GET /notifications", () => {
  it("a successful payment notifies once, with the name and amount but no full number", async () => {
    expect(await list()).toEqual({ items: [], unread: 0, notices: [] });
    const id = await pay("successful");
    await call("GET", `/transactions/${id}/status`); // checking again adds nothing
    const { items, unread } = await list();
    expect(unread).toBe(1);
    expect(items).toEqual([
      { id: expect.stringMatching(/^ntf_/), kind: "payment_succeeded", data: { transaction_id: id, amount_minor: cedis(20), counterparty: "Ama Mensah", account_name: "Telecel Cash" }, created_at: clock.toISOString(), read: false },
    ]);
    expect(JSON.stringify(items)).not.toContain("0558800487");
  });

  it("a delayed payment notifies once (pending then unknown), with its reference, then again when it settles", async () => {
    const id = await pay("pending");
    expect((await list()).items.map((n) => n.kind)).toEqual(["payment_delayed"]);
    expect((await list()).items[0].data.reference).toEqual(expect.any(String));
    await call("POST", `/dev/transactions/${id}/settle/failed`);
    await call("GET", `/transactions/${id}/status`);
    expect((await list()).items.map((n) => n.kind).sort()).toEqual(["payment_delayed", "payment_failed"]);
  });

  it("money arriving notifies once even if the provider resends it; a rule's transfer notifies as the rule", async () => {
    const rule = await call("POST", "/automation/rules", { name: "Wallet Balance Protection", source_account_id: "mtn-momo-main", destination_account_id: "gcb-savings", max_balance_minor: cedis(1_000), daily_limit_minor: cedis(5_000) });
    await call("POST", `/automation/rules/${rule.body.rules[0].id}/activate`, { mandate_expires_at: "2027-12-16T00:00:00Z" });
    await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(500) });
    await call("POST", "/dev/incoming/resend-last");
    const kinds = (await list()).items.map((n) => [n.kind, n.data]);
    expect(kinds).toContainEqual(["money_received", { amount_minor: cedis(500), account_name: "MTN MoMo" }]);
    expect(kinds).toContainEqual(["rule_moved", expect.objectContaining({ rule_name: "Wallet Balance Protection", counterparty: "GCB Savings", account_name: "MTN MoMo" })]);
    expect(kinds.filter(([k]) => k === "money_received")).toHaveLength(1);
    expect(kinds.filter(([k]) => k === "payment_succeeded")).toHaveLength(0);
  });

  it("a rule that hits its daily limit says so", async () => {
    const rule = await call("POST", "/automation/rules", { name: "Small sweep", source_account_id: "mtn-momo-main", destination_account_id: "gcb-savings", max_balance_minor: cedis(100), daily_limit_minor: cedis(10) });
    await call("POST", `/automation/rules/${rule.body.rules[0].id}/activate`, { mandate_expires_at: "2027-12-16T00:00:00Z" });
    await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(500) });
    await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(500) });
    expect((await list()).items.find((n) => n.kind === "rule_skipped")?.data).toEqual({ rule_id: rule.body.rules[0].id, rule_name: "Small sweep", reason: "daily_limit_reached" });
  });

  it("mark one or all read; another user's notifications are not found", async () => {
    await pay("successful");
    await pay("failed");
    const [first] = (await list()).items;
    expect((await call("POST", `/notifications/${first.id}/read`)).body).toEqual({ unread: 1 });
    expect((await call("POST", `/notifications/${first.id}/read`, undefined, {}, "other")).status).toBe(404);
    expect((await call("GET", "/notifications", undefined, {}, "other")).body).toEqual({ items: [], unread: 0, notices: [] });
    expect((await call("POST", "/notifications/read-all")).body).toEqual({ marked: 1, unread: 0 });
    expect((await list()).items.every((n) => n.read)).toBe(true);
    expect((await call("GET", "/notifications", undefined, {}, null)).status).toBe(401);
  });

  it("the dedupe key keeps one row per event", () => {
    const repo = new NotificationRepository(db);
    expect(repo.add(DEMO_USER, "money_received", { amount_minor: 100 }, "in:EV-1", clock)).toBe(true);
    expect(repo.add(DEMO_USER, "money_received", { amount_minor: 100 }, "in:EV-1", clock)).toBe(false);
  });
});

describe("bill reminders", () => {
  it("set on a saved biller, reminds once per due date, and only reminds", async () => {
    const saved = (await call("POST", "/bills/saved", { biller_id: "ecg-prepaid", reference: "01234567890", nickname: "Home light" })).body.saved;
    expect(saved.reminder).toBeNull();
    const set = await call("PUT", `/bills/saved/${saved.id}/reminder`, { due_day: 18, days_before: 3 });
    expect(set.body.saved.reminder).toEqual({ due_day: 18, days_before: 3, next_due: "2026-12-18" });
    const first = await list();
    expect(first.items).toEqual([
      expect.objectContaining({ kind: "bill_due", data: { saved_biller_id: saved.id, counterparty: "Home light", reference_masked: saved.reference_masked, due_date: "2026-12-18" }, read: false }),
    ]);
    expect(JSON.stringify(first.items)).not.toContain("01234567890");
    expect((await list()).items).toHaveLength(1); // checked again: still one
    // Nothing was paid.
    expect((await call("GET", "/transactions")).body.transactions).toHaveLength(0);
  });

  it("not before the window; invalid settings, other users and removal", async () => {
    const saved = (await call("POST", "/bills/saved", { biller_id: "ecg-prepaid", reference: "01234567890" })).body.saved;
    await call("PUT", `/bills/saved/${saved.id}/reminder`, { due_day: 25, days_before: 3 });
    expect((await list()).items).toEqual([]);
    expect((await call("PUT", `/bills/saved/${saved.id}/reminder`, { due_day: 31, days_before: 3 })).status).toBe(422);
    expect((await call("PUT", `/bills/saved/${saved.id}/reminder`, { due_day: 18, days_before: 3 }, {}, "other")).status).toBe(404);
    expect((await call("DELETE", `/bills/saved/${saved.id}/reminder`)).body.saved.reminder).toBeNull();
    // Removing the saved biller removes its reminder too.
    await call("PUT", `/bills/saved/${saved.id}/reminder`, { due_day: 18, days_before: 3 });
    expect((await call("DELETE", `/bills/saved/${saved.id}`)).status).toBe(200);
    expect((await list()).items).toEqual([]);
  });
});

