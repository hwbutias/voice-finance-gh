import { beforeEach, describe, expect, it } from "vitest";
import { createLedger, reconcile, setFloatAlert, settleAgentTransaction, startAgentTransaction, type AgentLedger } from "../src/agent.js";
import { AccountRepository, AgentRepository, openDatabase, type Database } from "../src/db/index.js";
import { cedis, pesewas } from "../src/money.js";

const NOW = new Date("2026-12-15T10:00:00Z");
const schedule = { basisPoints: 50, min: pesewas(10), max: cedis(5) };

let db: Database;
let repo: AgentRepository;

const opening = (): AgentLedger =>
  setFloatAlert(
    createLedger({ floats: { mtn: cedis(2_000), telecel: cedis(800), at: cedis(300) }, cash: cedis(1_500), commissionSchedule: { mtn: schedule, telecel: schedule, at: { ...schedule, basisPoints: 40 } } }),
    "telecel",
    cedis(500),
  );

beforeEach(() => {
  db = openDatabase();
  new AccountRepository(db).addUser({ id: "u1", displayName: "Yaw", preferredLanguage: "en" }, NOW);
  repo = new AgentRepository(db);
  repo.createAgent("ag1", "u1", opening(), NOW);
});

const start = (id: string, kind: "cash_in" | "cash_out", amount = cedis(500)) =>
  repo.update("ag1", (l) => startAgentTransaction(l, { id, kind, network: "mtn", amount, customerPhone: "0558800487", now: NOW }), NOW);
const settle = (id: string, outcome: "confirmed" | "failed") =>
  repo.update("ag1", (l) => settleAgentTransaction(l, id, outcome, `REF-${id}-${outcome}`, NOW), NOW);

describe("agent records in the database", () => {
  it("saves and reloads the opening ledger exactly", () => {
    expect(repo.load("ag1")).toEqual(opening());
    expect(repo.agentIdForUser("u1")).toBe("ag1");
    expect(repo.load("nope")).toBeNull();
  });

  it("a pending transaction is saved without moving float or cash", () => {
    expect(start("t1", "cash_in")?.ok).toBe(true);
    const l = repo.load("ag1")!;
    expect(l.transactions[0]).toMatchObject({ id: "t1", status: "pending", customerPhoneE164: "+233558800487" });
    expect(l.floats.mtn).toBe(cedis(2_000));
  });

  it("confirmation moves float and cash, and is saved", () => {
    start("t1", "cash_in");
    settle("t1", "confirmed");
    const l = repo.load("ag1")!;
    expect(l.floats.mtn).toBe(cedis(1_500));
    expect(l.cash).toBe(cedis(2_000));
    expect(l.transactions[0]).toMatchObject({ status: "confirmed", providerReference: "REF-t1-confirmed" });
  });

  it("a refusal from the core saves nothing", () => {
    const r = start("t1", "cash_out", cedis(9_999));
    expect(r).toMatchObject({ ok: false, error: "insufficient_cash" });
    expect(repo.load("ag1")!.transactions).toEqual([]);
  });

  it("a conflicting answer after confirmation is refused by the core", () => {
    start("t1", "cash_in");
    settle("t1", "confirmed");
    expect(settle("t1", "failed")).toMatchObject({ ok: false, error: "conflicting_status" });
  });

  it("the database refuses to change a final transaction or delete any", () => {
    start("t1", "cash_in");
    settle("t1", "confirmed");
    expect(() => db.exec("UPDATE agent_transactions SET status = 'failed' WHERE id = 't1'")).toThrow(/final/);
    start("t2", "cash_in");
    expect(() => db.exec("UPDATE agent_transactions SET amount_minor = 1 WHERE id = 't2'")).toThrow(/locked/);
    expect(() => db.exec("DELETE FROM agent_transactions")).toThrow(/cannot be deleted/);
  });

  it("the database refuses a non-Ghana customer number", () => {
    expect(() =>
      db.exec("INSERT INTO agent_transactions (id, agent_id, kind, network, amount_minor, commission_minor, customer_phone_e164, status, created_at, position) VALUES ('x', 'ag1', 'cash_in', 'mtn', 100, 0, '0558800487', 'pending', 'now', 99)"),
    ).toThrow(/CHECK/);
  });

  it("alerts and commission rates round-trip", () => {
    repo.update("ag1", (l) => ({ ok: true, value: setFloatAlert(l, "at", cedis(100)) }), NOW);
    const l = repo.load("ag1")!;
    expect(l.alerts).toEqual([{ network: "telecel", threshold: cedis(500) }, { network: "at", threshold: cedis(100) }]);
    expect(l.commissionSchedule.at.basisPoints).toBe(40);
  });

  it("keeps the order transactions were recorded in", () => {
    for (const id of ["b", "a", "c"]) start(id, "cash_in", cedis(10));
    expect(repo.load("ag1")!.transactions.map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("reconciliations are stored and can't be changed", () => {
    const l = repo.load("ag1")!;
    const rec = reconcile(l, { reportedFloats: { ...l.floats, mtn: pesewas(l.floats.mtn - cedis(50)) }, countedCash: l.cash, now: NOW });
    repo.saveReconciliation("ag1", rec);
    expect(repo.reconciliations("ag1")).toEqual([rec]);
    expect(() => db.exec("UPDATE agent_reconciliations SET status = 'balanced'")).toThrow(/append-only/);
  });
});
