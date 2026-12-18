/** The automation screens' store, against the real dev API server and an in-memory database. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AutomationRepository, openDatabase, type Database } from "../../../src/db/index.js";
import { cedis } from "../../../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiAutomationStore } from "./api-store";
import { LIMIT_REQUIRED, type DraftInput } from "./store";

const TOKEN = "test-token-0123456789abcdef0123456789";
let db: Database;
let server: Server;
let base: string;

beforeEach(async () => {
  db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function loaded() {
  const store = new ApiAutomationStore({ baseUrl: base, headers: { Authorization: `Bearer ${TOKEN}` } });
  expect(await store.load()).toBe(true);
  return store;
}
const WALLET: DraftInput = {
  name: "Wallet Balance Protection",
  sourceAccountId: "mtn-momo-main",
  destinationAccountId: "gcb-savings",
  maxBalance: cedis(1_000),
  dailyLimit: cedis(5_000),
  feeHandling: "from_transfer",
};
const saved = () => new AutomationRepository(db).load(DEMO_USER);
const balance = (store: ApiAutomationStore, id: string) => store.getState().accounts.find((a) => a.id === id)?.balance;

describe("automation over the API", () => {
  it("loads accounts with balances from the providers", async () => {
    const store = await loaded();
    expect(balance(store, "mtn-momo-main")).toBe(cedis(1_250));
    expect(store.getState().automation.rules).toEqual([]);
  });

  it("save as draft, turn on (mandate), pause, resume, delete: each saved in the database", async () => {
    const store = await loaded();
    const id = await store.saveDraft(WALLET);
    expect(id).toBeTruthy();
    expect(saved().rules[0]).toMatchObject({ id, status: "draft", dailyLimit: cedis(5_000) });

    expect(await store.activate(id!)).toBe(true);
    expect(saved().rules[0]?.status).toBe("active");
    expect(store.getState().automation.rules[0]?.mandateId).toMatch(/^DEMO-MTN-MOMO-MANDATE-/);

    await store.pause(id!);
    expect(saved().rules[0]?.status).toBe("paused");
    await store.resume(id!);
    expect(saved().rules[0]?.status).toBe("active");
    await store.remove(id!);
    expect(saved().rules).toEqual([]);
    expect(store.getState().log.map((e) => e.kind)).toEqual(["deleted", "resumed", "paused", "activated"]);
  });

  it('"Check now" on a provider that reports balances: refused, with the reason shown', async () => {
    const store = await loaded();
    const id = await store.saveDraft(WALLET);
    await store.activate(id!);
    expect(await store.checkNow(id!, cedis(5_000))).toEqual({ ok: false });
    expect(store.getState().error).toMatch(/runs by itself/);
  });

  it("the server refuses to turn on a rule without a limit, and the screen shows why", async () => {
    const store = await loaded();
    const { dailyLimit: _, ...noLimit } = WALLET;
    const id = await store.saveDraft(noLimit);
    expect(await store.activate(id!)).toBe(false);
    expect(store.getState().error).toBe(LIMIT_REQUIRED);
    expect(saved().rules[0]?.status).toBe("draft");
  });

  it("editing an active rule switches it off until approved again", async () => {
    const store = await loaded();
    const id = await store.saveDraft(WALLET);
    await store.activate(id!);
    expect(await store.saveDraft({ ...WALLET, maxBalance: cedis(1_500) }, id!)).toBe(id);
    expect(saved().rules[0]).toMatchObject({ status: "draft", maxBalance: cedis(1_500), mandateId: null });
    expect(store.getState().log[0]).toMatchObject({ kind: "edited" });
  });

  it("the server's preview: now and the PRD's examples", async () => {
    const store = await loaded();
    const preview = await store.preview(WALLET);
    if (!preview.ok) throw new Error(preview.message);
    expect(preview.now).toMatchObject({ balance: cedis(1_250), decision: { moves: true, amount: 24_752, fee: 248 } });
    expect(preview.scenarios.map((s) => s.decision.moves)).toEqual([true, true, false]);
  });

  it("an invalid rule's preview explains why with account names", async () => {
    const store = await loaded();
    const preview = await store.preview({ ...WALLET, destinationAccountId: "mtn-momo-main" });
    expect(preview.ok).toBe(false);
    if (!preview.ok) expect(preview.message).not.toContain("mtn-momo-main");
  });

  it("money arrives: the excess really moves to savings; a resent notice is ignored", async () => {
    const store = await loaded();
    await store.activate((await store.saveDraft(WALLET))!);
    await store.receive("mtn-momo-main", cedis(4_000));
    expect(store.getState().log.slice(0, 2)).toMatchObject([
      { kind: "planned", amount: cedis(4_240), fee: cedis(10), destinationName: "GCB Savings", result: "moved" },
      { kind: "incoming", amount: cedis(4_000), accountName: "MTN MoMo" },
    ]);
    // Balances come from the providers: MTN back to the limit, savings up by the amount sent.
    expect(balance(store, "mtn-momo-main")).toBe(cedis(1_000));
    expect(balance(store, "gcb-savings")).toBe(cedis(3_000 + 4_240));

    await store.resendLastEvent();
    expect(store.getState().log[0]).toMatchObject({ kind: "duplicate" });
    expect(saved().executions).toHaveLength(1);
    expect(balance(store, "gcb-savings")).toBe(cedis(3_000 + 4_240));
  });

  it("a transfer the provider refuses shows as not sent, with the reason", async () => {
    const store = await loaded();
    const id = (await store.saveDraft(WALLET))!;
    await store.activate(id);
    await store.pause(id);
    await store.receive("mtn-momo-main", cedis(4_000)); // paused: the rule doesn't plan anything
    expect(store.getState().log[0]).toMatchObject({ kind: "incoming" });

    // Planned while active, then the rule is paused before it can send.
    await store.resume(id);
    const repo = new AutomationRepository(db);
    repo.processIncoming(DEMO_USER, { eventId: "E-X", accountId: "mtn-momo-main", amount: cedis(1), balanceAfter: cedis(9_000), at: new Date().toISOString() }, () => cedis(10), new Date());
    await store.pause(id);
    await store.receive("mtn-momo-main", cedis(1)); // the next notice runs pending transfers
    const again = await loaded();
    expect(again.getState().log.find((e) => e.kind === "planned")).toMatchObject({ result: "not_sent", reason: "rule_not_active" });
  });

  it("history comes back from the server after a reload", async () => {
    const first = await loaded();
    await first.activate((await first.saveDraft(WALLET))!);
    await first.receive("mtn-momo-main", cedis(4_000));
    const again = await loaded();
    expect(again.getState().log).toMatchObject([{ kind: "planned", ruleName: "Wallet Balance Protection", result: "moved" }]);
  });

  it("emergency stop pauses every active rule", async () => {
    const store = await loaded();
    await store.activate((await store.saveDraft(WALLET))!);
    await store.emergencyPause();
    expect(saved().rules.map((r) => r.status)).toEqual(["paused"]);
  });

  it("if the server is down, the screen says so", async () => {
    const store = new ApiAutomationStore({ baseUrl: "http://127.0.0.1:1" });
    expect(await store.load()).toBe(false);
    expect(store.getState().error).toContain("can't be reached");
  });
});
