import { beforeEach, describe, expect, it } from "vitest";
import { activateRule, addRule, createBalanceCapRule, deleteRule, pauseAll, type AutomationState, type IncomingEvent } from "../src/automation.js";
import { AccountRepository, AutomationRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis, pesewas, type Pesewas } from "../src/money.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const MANDATE = { actor: "user" as const, mandateId: "DEMO-MANDATE-1", mandateExpiresAt: "2027-12-15T00:00:00Z", now: NOW };
const fee = (amount: Pesewas) => pesewas(Math.min(1000, Math.ceil(amount / 100)));

let db: Database;
let repo: AutomationRepository;

beforeEach(() => {
  db = openDatabase();
  const accounts = new AccountRepository(db);
  repo = new AutomationRepository(db);
  for (const [user, ids] of [["u1", ["mtn", "gcb"]], ["u2", ["u2-mtn"]]] as const) {
    accounts.addUser({ id: user, displayName: user, preferredLanguage: "en" }, NOW);
    ids.forEach((id, i) =>
      accounts.linkAccount({ id, userId: user, providerId: id, kind: i === 0 ? "mobile_money" : "bank", displayName: id, identifierMasked: "••• 0001", providerAccountRef: `REF-${id}` }, NOW),
    );
  }
});

const cap = (id = "r1", source = "mtn", destination = "gcb") => {
  const r = createBalanceCapRule({ id, name: "Wallet Balance Protection", sourceAccountId: source, destinationAccountId: destination, maxBalance: cedis(1_000) });
  if (!r.ok) throw new Error(r.message);
  return r.value;
};
const add = (s: AutomationState, rule = cap()) => ({ ok: true as const, value: addRule(s, rule) });
const incoming = (eventId: string, balanceAfter: Pesewas): IncomingEvent => ({ eventId, accountId: "mtn", amount: cedis(4_000), balanceAfter, at: "2026-12-15T10:05:00Z" });

describe("automation rules in the database", () => {
  it("saves and reloads a rule exactly, as a draft", () => {
    expect(repo.update("u1", (s) => add(s), NOW).ok).toBe(true);
    expect(repo.load("u1").rules).toEqual([cap()]);
    expect(repo.load("u2").rules).toEqual([]);
  });

  it("activation goes through the engine: the AI is refused, the user with a mandate is not", () => {
    repo.update("u1", (s) => add(s), NOW);
    expect(repo.update("u1", (s) => activateRule(s, "r1", { ...MANDATE, actor: "ai" }), NOW)).toMatchObject({ ok: false, error: "ai_cannot_activate" });
    expect(repo.load("u1").rules[0]?.status).toBe("draft");
    expect(repo.update("u1", (s) => activateRule(s, "r1", MANDATE), NOW).ok).toBe(true);
    expect(repo.load("u1").rules[0]).toMatchObject({ status: "active", mandateId: "DEMO-MANDATE-1" });
  });

  it("the database itself refuses an active rule without a mandate", () => {
    repo.update("u1", (s) => add(s), NOW);
    expect(() => db.exec("UPDATE automation_rules SET status = 'active' WHERE id = 'r1'")).toThrow(/CHECK/);
  });

  it("a rule can only use the user's own accounts", () => {
    expect(repo.update("u1", (s) => add(s, cap("r1", "mtn", "u2-mtn")), NOW)).toMatchObject({ ok: false, error: "account_not_owned" });
    expect(repo.load("u1").rules).toEqual([]);
  });

  it("deleting hides the rule but keeps its executions", () => {
    repo.update("u1", (s) => add(s), NOW);
    repo.update("u1", (s) => activateRule(s, "r1", MANDATE), NOW);
    repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    expect(repo.update("u1", (s) => deleteRule(s, "r1"), NOW).ok).toBe(true);
    const state = repo.load("u1");
    expect(state.rules).toEqual([]);
    expect(state.executions).toHaveLength(1);
    // A deleted active rule is stored as paused, so it can never run.
    expect(db.prepare("SELECT status, deleted_at IS NOT NULL AS deleted FROM automation_rules WHERE id = 'r1'").get()).toEqual({ status: "paused", deleted: 1 });
  });

  it("emergency pause is saved for every rule", () => {
    repo.update("u1", (s) => add(s), NOW);
    repo.update("u1", (s) => activateRule(s, "r1", MANDATE), NOW);
    repo.update("u1", (s) => ({ ok: true, value: pauseAll(s) }), NOW);
    expect(repo.load("u1").rules.map((r) => r.status)).toEqual(["paused"]);
  });

  it("keeps rules in the order they were created, also after edits", () => {
    repo.update("u1", (s) => add(s, cap("r1")), NOW);
    repo.update("u1", (s) => add(s, { ...cap("r2", "gcb", "mtn"), name: "Second" }), NOW);
    repo.update("u1", (s) => add(s, { ...cap("r1"), name: "Renamed" }), NOW);
    expect(repo.load("u1").rules.map((r) => `${r.id}:${r.name}`)).toEqual(["r1:Renamed", "r2:Second"]);
  });
});

describe("running rules from stored state", () => {
  beforeEach(() => {
    repo.update("u1", (s) => add(s), NOW);
    repo.update("u1", (s) => activateRule(s, "r1", MANDATE), NOW);
  });

  it("records the planned sweep", () => {
    const r = repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    expect(r.executions).toEqual([expect.objectContaining({ status: "planned", amount: cedis(3_990), fee: cedis(10) })]);
    expect(repo.load("u1").executions).toEqual(r.executions);
  });

  it("the same event twice runs once, even across reloads", () => {
    repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    const again = repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    expect(again.duplicate).toBe(true);
    expect(repo.load("u1").executions).toHaveLength(1);
  });

  it("event IDs are tracked per user", () => {
    repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    expect(repo.processIncoming("u2", incoming("e1", cedis(5_000)), fee, NOW).duplicate).toBe(false);
  });

  it("the daily limit counts sweeps saved earlier", () => {
    repo.update("u1", (s) => ({ ok: true, value: { ...s, rules: s.rules.map((r) => ({ ...r, dailyLimit: cedis(5_000) })) } }), NOW);
    repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW); // 3,990 + 10 fee
    const second = repo.processIncoming("u1", incoming("e2", cedis(5_000)), fee, NOW);
    // 4,000 of the 5,000 limit was used (3,990 + 10 fee), so at most 1,000 more leaves the account.
    const e = second.executions[0]!;
    expect(e.status).toBe("planned");
    expect(e.amount + e.fee).toBeLessThanOrEqual(cedis(1_000));
    expect(e.amount + e.fee).toBeGreaterThan(cedis(999));
  });

  it("an expired mandate suspends the rule, and that is saved", () => {
    const late = { ...incoming("e9", cedis(5_000)), at: "2028-01-01T00:00:00Z" };
    repo.processIncoming("u1", late, fee, NOW);
    expect(repo.load("u1").rules[0]?.status).toBe("suspended");
    expect(repo.load("u1").executions[0]).toMatchObject({ status: "skipped", reason: "mandate_expired" });
  });

  it("executions can't be edited or deleted", () => {
    repo.processIncoming("u1", incoming("e1", cedis(5_000)), fee, NOW);
    expect(() => db.exec("UPDATE automation_executions SET amount_minor = 1")).toThrow(/append-only/);
    expect(() => db.exec("DELETE FROM automation_executions")).toThrow(/append-only/);
  });
});
