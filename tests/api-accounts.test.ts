import { beforeEach, describe, expect, it } from "vitest";
import { AccountRepository, AutomationRepository, openDatabase, type Database } from "../src/db/index.js";
import { addRule, activateRule, createBalanceCapRule } from "../src/automation.js";
import { cedis } from "../src/money.js";
import { maskAccountNumber } from "../src/server/accounts.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";

let clock = new Date("2026-12-15T10:00:00Z");
let db: Database;
let handler: Handler;

const call = async (method: string, path: string, body?: unknown, user: string | null = DEMO_USER) => {
  const request: ApiRequest = { method, path, query: {}, headers: user ? { authorization: user } : {}, body };
  return (await handler(request)) as { status: number; body: any };
};

beforeEach(() => {
  clock = new Date("2026-12-15T10:00:00Z");
  db = openDatabase();
  seedDemoData(db, clock);
  new AccountRepository(db).addUser({ id: "other", displayName: "Kwame", preferredLanguage: "en" }, clock);
  handler = createDevServer(db, (r) => r.headers.authorization ?? null, { now: () => clock }).handler;
});

/** Start adding Ecobank, approve on the (simulated) provider prompt, finish. */
async function addEcobank(nickname?: string) {
  const started = await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1441 0001 2345" });
  expect(started.status).toBe(202);
  await call("POST", `/dev/account-links/${started.body.link.id}/approve`);
  return call("POST", `/accounts/links/${started.body.link.id}/finish`, nickname ? { nickname } : undefined);
}

describe("listing (PRD ACC-001)", () => {
  it("shows every account with its status, and the providers you can add", async () => {
    const r = await call("GET", "/accounts/manage");
    expect(r.status).toBe(200);
    expect(r.body.accounts.map((a: any) => [a.id, a.status]).sort()).toEqual([
      ["at-money-main", "connected"],
      ["gcb-savings", "connected"],
      ["mtn-momo-main", "connected"],
      ["telecel-cash-main", "connected"],
    ]);
    expect(r.body.accounts.find((a: any) => a.id === "mtn-momo-main")).toMatchObject({ provider_name: "MTN MoMo", masked: "024 ••• 1250", is_default: false });
    expect(r.body.default_account_id).toBeNull();
    expect(r.body.providers.map((p: any) => p.id)).toContain("eco-bank");
    expect(JSON.stringify(r.body)).not.toMatch(/\d{5,}/); // never a full number
  });

  it("needs sign-in", async () => {
    expect((await call("GET", "/accounts/manage", undefined, null)).status).toBe(401);
  });
});

describe("adding an account", () => {
  it("waits for approval on the provider's prompt, then connects it", async () => {
    const started = await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1441 0001 2345" });
    expect(started.body.link).toMatchObject({ status: "waiting", masked: "••• 2345", provider_name: "Ecobank" });
    expect(started.body.link.instructions).toMatch(/never asks for your PIN/);

    const early = await call("POST", `/accounts/links/${started.body.link.id}/finish`);
    expect(early).toMatchObject({ status: 409, body: { error: "awaiting_approval" } });

    await call("POST", `/dev/account-links/${started.body.link.id}/approve`);
    expect((await call("GET", `/accounts/links/${started.body.link.id}`)).body.link.status).toBe("approved");
    const done = await call("POST", `/accounts/links/${started.body.link.id}/finish`, { nickname: "School fees" });
    expect(done.status).toBe(200);
    expect(done.body.account).toMatchObject({ name: "School fees", nickname: "School fees", status: "connected", kind: "bank", masked: "••• 2345" });
    expect(done.body.account.consent_expires_at).toBe("2027-03-15T10:00:00.000Z"); // 90 demo days

    // Usable for payments now, under its new name.
    const usable = await call("GET", "/accounts");
    expect(usable.body.accounts.map((a: any) => a.name)).toContain("School fees");
    // Only one tap finishes it.
    expect((await call("POST", `/accounts/links/${started.body.link.id}/finish`)).body.error).toBe("already_finished");
  });

  it("connects nothing when the user declines on the provider's prompt", async () => {
    const started = await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "14410001 2345" });
    await call("POST", `/dev/account-links/${started.body.link.id}/decline`);
    expect((await call("POST", `/accounts/links/${started.body.link.id}/finish`)).body.error).toBe("link_declined");
    expect((await call("GET", "/accounts")).body.accounts).toHaveLength(4);
  });

  it("refuses an unknown number, a PIN field, and an unknown provider", async () => {
    expect((await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1111 2222 3333" })).body.error).toBe("account_not_found");
    expect((await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1441 0001 2345", pin: "1234" })).status).toBe(400);
    expect((await call("POST", "/accounts/link", { provider_id: "nope", account_number: "1441 0001 2345" })).status).toBe(404);
  });

  it("runs out of time if nobody approves", async () => {
    const started = await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1441 0001 2345" });
    clock = new Date(clock.getTime() + 11 * 60 * 1000);
    expect((await call("GET", `/accounts/links/${started.body.link.id}`)).status).toBe(410);
  });

  it("won't connect an account already linked to someone else", async () => {
    const started = await call("POST", "/accounts/link", { provider_id: "mtn-momo", account_number: "0244001250" }, "other");
    await call("POST", `/dev/account-links/${started.body.link.id}/approve`, undefined, "other");
    expect((await call("POST", `/accounts/links/${started.body.link.id}/finish`, undefined, "other")).body.error).toBe("linked_elsewhere");
  });

  it("keeps other users' requests private", async () => {
    const started = await call("POST", "/accounts/link", { provider_id: "eco-bank", account_number: "1441 0001 2345" });
    expect((await call("GET", `/accounts/links/${started.body.link.id}`, undefined, "other")).status).toBe(404);
    expect((await call("POST", `/dev/account-links/${started.body.link.id}/approve`, undefined, "other")).status).toBe(404);
  });
});

describe("names and the default account (ACC-04)", () => {
  it("renames an account and clears the name again", async () => {
    const named = await call("PATCH", "/accounts/mtn-momo-main", { nickname: "Chop money" });
    expect(named.body.account).toMatchObject({ name: "Chop money", nickname: "Chop money" });
    expect((await call("GET", "/balances")).body.accounts.find((a: any) => a.account_id === "mtn-momo-main").name).toBe("Chop money");
    const cleared = await call("PATCH", "/accounts/mtn-momo-main", { nickname: null });
    expect(cleared.body.account.name).toBe("MTN MoMo");
    expect((await call("PATCH", "/accounts/mtn-momo-main", { nickname: "x".repeat(31) })).status).toBe(400);
  });

  it("sets the default account that payments use when you don't say", async () => {
    await call("PATCH", "/accounts/telecel-cash-main", { make_default: true });
    expect((await call("GET", "/accounts")).body.default_account_id).toBe("telecel-cash-main");
    const list = (await call("GET", "/accounts/manage")).body.accounts;
    expect(list.filter((a: any) => a.is_default).map((a: any) => a.id)).toEqual(["telecel-cash-main"]);
  });

  it("can't touch another user's account", async () => {
    expect((await call("PATCH", "/accounts/mtn-momo-main", { nickname: "Mine" }, "other")).status).toBe(404);
    expect((await call("DELETE", "/accounts/mtn-momo-main", undefined, "other")).status).toBe(404);
  });
});

describe("expired and disconnected accounts", () => {
  it("an expired account can't be used until it is reconnected (with the provider's approval)", async () => {
    await call("PATCH", "/accounts/at-money-main", { make_default: true });
    await call("POST", "/dev/accounts/at-money-main/expire");
    expect((await call("GET", "/accounts")).body.accounts.map((a: any) => a.id)).not.toContain("at-money-main");
    expect((await call("GET", "/accounts/manage")).body.accounts.find((a: any) => a.id === "at-money-main").status).toBe("expired");
    expect((await call("PATCH", "/accounts/at-money-main", { make_default: true })).body.error).toBe("not_connected");

    const started = await call("POST", "/accounts/at-money-main/reconnect");
    expect(started.body.link).toMatchObject({ reconnects: "at-money-main", masked: "026 ••• 0007" });
    await call("POST", `/dev/account-links/${started.body.link.id}/approve`);
    const done = await call("POST", `/accounts/links/${started.body.link.id}/finish`);
    expect(done.body).toMatchObject({ reconnected: true, account: { id: "at-money-main", status: "connected" } });
    expect((await call("POST", "/accounts/at-money-main/reconnect")).body.error).toBe("already_connected");
  });

  it("disconnecting keeps the account in the list, stops payments from it, and pauses its rules", async () => {
    const repo = new AutomationRepository(db);
    const rule = createBalanceCapRule({
      id: "r1",
      name: "Keep MTN under 1,000",
      sourceAccountId: "mtn-momo-main",
      destinationAccountId: "gcb-savings",
      maxBalance: cedis(1_000),
      minTransfer: cedis(10),
      feeHandling: "from_transfer",
    });
    expect(rule.ok).toBe(true);
    if (!rule.ok) return;
    repo.update(DEMO_USER, (s) => ({ ok: true, value: addRule(s, rule.value) }), clock);
    expect(repo.update(DEMO_USER, (s) => activateRule(s, "r1", { actor: "user", mandateId: "M1", mandateExpiresAt: "2027-12-01T00:00:00Z", now: clock }), clock).ok).toBe(true);
    await call("PATCH", "/accounts/mtn-momo-main", { make_default: true });

    const r = await call("DELETE", "/accounts/mtn-momo-main");
    expect(r.body).toMatchObject({ account: { status: "revoked", is_default: false }, paused_rule_ids: ["r1"] });
    expect(repo.load(DEMO_USER).rules[0]!.status).toBe("paused");
    expect((await call("GET", "/accounts")).body).toMatchObject({ default_account_id: null });
    expect((await call("GET", "/accounts")).body.accounts.map((a: any) => a.id)).not.toContain("mtn-momo-main");
    const prepare = await handler({
      method: "POST",
      path: "/transactions/prepare",
      query: {},
      headers: { authorization: DEMO_USER, "idempotency-key": "key-0001" },
      body: { source_account_id: "mtn-momo-main", recipient_phone: "0558800487", amount_minor: 1000 },
    });
    expect(prepare.body).toMatchObject({ error: "account_not_found" });
    expect((await call("DELETE", "/accounts/mtn-momo-main")).body.error).toBe("already_disconnected");

    // Adding it again by its number brings the same account back.
    const started = await call("POST", "/accounts/link", { provider_id: "mtn-momo", account_number: "024 400 1250" });
    await call("POST", `/dev/account-links/${started.body.link.id}/approve`);
    const back = await call("POST", `/accounts/links/${started.body.link.id}/finish`);
    expect(back.body).toMatchObject({ reconnected: true, account: { id: "mtn-momo-main", status: "connected" } });
  });

  it("adding a brand-new account works end to end", async () => {
    const done = await addEcobank();
    expect(done.body.account.name).toBe("Ecobank Current");
  });
});

describe("maskAccountNumber", () => {
  it("never shows more than 4 digits in a row", () => {
    expect(maskAccountNumber("0244001250")).toBe("024 ••• 1250");
    expect(maskAccountNumber("1441 0001 2345")).toBe("••• 2345");
  });
});

describe("personal and business accounts (ACC-10)", () => {
  it("every account starts personal; the owner can mark one for business and back", async () => {
    const before = await call("GET", "/accounts/manage");
    expect(new Set(before.body.accounts.map((a: any) => a.purpose))).toEqual(new Set(["personal"]));
    const marked = await call("PATCH", "/accounts/mtn-momo-main", { purpose: "business" });
    expect(marked.body.account).toMatchObject({ id: "mtn-momo-main", purpose: "business" });
    expect((await call("GET", "/accounts/manage")).body.accounts.find((a: any) => a.id === "mtn-momo-main").purpose).toBe("business");
    expect((await call("PATCH", "/accounts/mtn-momo-main", { purpose: "personal" })).body.account.purpose).toBe("personal");
  });

  it("refuses other values and other people's accounts", async () => {
    expect((await call("PATCH", "/accounts/mtn-momo-main", { purpose: "shared" })).status).toBe(400);
    expect((await call("PATCH", "/accounts/mtn-momo-main", { purpose: "business" }, "other")).status).toBe(404);
  });
});
