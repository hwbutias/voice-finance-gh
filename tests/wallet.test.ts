/** Free wallet linking from the networks' own MoMo messages. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createWalletApi } from "../src/server/wallet.js";

const NOW = new Date("2026-12-23T12:00:00Z");
function setup() {
  const db = openDatabase();
  for (const u of ["u1", "u2"]) db.prepare("INSERT INTO users (id, display_name, created_at) VALUES (?, 'A', '2026-12-01T00:00:00Z')").run(u);
  const as = (user: string) => {
    const api = createWalletApi({ db, authenticate: () => user, now: () => NOW });
    return async (method: string, path: string, body?: unknown) => (await api({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
  };
  return { db, call: as("u1"), other: as("u2") };
}
const RECEIVED = "Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Transaction ID: 51234567890.";
const SENT = "Payment made for GHS 20.00 to KOFI BOATENG. Fee charged: GHS 0.20. Current Balance: GHS 100.30. Transaction ID: 51234567891.";

describe("wallet linked from MoMo messages", () => {
  it("keeps what each message says, the latest balance, never the text, never twice", async () => {
    const { db, call, other } = setup();
    const r = await call("POST", "/wallet/messages", {
      messages: [
        { body: RECEIVED, sender: "MobileMoney", at: "2026-12-23T09:00:00Z", source: "phone" },
        { body: SENT, sender: "MobileMoney", at: "2026-12-23T10:00:00Z", source: "phone" },
        { body: RECEIVED, sender: "MobileMoney", at: "2026-12-23T09:00:00Z", source: "phone" },
        { body: "Your MoMo PIN reset code is 123456.", sender: "MobileMoney", source: "phone" },
        { body: "Hello, see you at 6", sender: "Ama", source: "phone" },
      ],
    });
    expect(r.body).toMatchObject({ added: 2, duplicate: 1, ignored: 2 });
    const w = (await call("GET", "/wallet")).body;
    expect(w.linked).toBe(true);
    expect(w.networks).toEqual([{ network: "mtn", balance_minor: 10030, as_of: "2026-12-23T10:00:00.000Z", count: 2 }]);
    expect(w.recent[0]).toMatchObject({ direction: "out", amount_minor: 2000, counterparty: "KOFI BOATENG" });
    // The text itself is nowhere in the database.
    const dump = JSON.stringify(db.prepare("SELECT * FROM wallet_messages").all());
    expect(dump).not.toContain("Payment made for");
    // Someone else sees nothing; unlinking removes everything.
    expect((await other("GET", "/wallet")).body.linked).toBe(false);
    expect((await call("DELETE", "/wallet")).body.removed).toBe(2);
    expect((await call("GET", "/wallet")).body.linked).toBe(false);
  });
});

import { balanceAlertIn } from "../app/src/wallet/alert.js";
describe("low-balance alert", () => {
  it("notifies once when the network's balance drops below it, again only after it went back above", async () => {
    const db = openDatabase();
    db.prepare("INSERT INTO users (id, display_name, created_at) VALUES ('u1', 'A', '2026-12-01T00:00:00Z')").run();
    const sent: Array<{ kind: string; data: Record<string, unknown> }> = [];
    let t = Date.parse("2026-12-23T12:00:00Z");
    const api = createWalletApi({ db, authenticate: () => "u1", now: () => new Date((t += 60_000)), notify: async (_u, n) => (sent.push(n), 1) });
    const call = async (method: string, path: string, body?: unknown) => (await api({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
    const msg = (n: number, bal: string) => ({ body: `Payment made for GHS 1.00 to SHOP. Current Balance: GHS ${bal}. Transaction ID: 9000000${n}.`, sender: "MobileMoney", at: new Date(t).toISOString(), source: "phone" });
    expect((await call("PUT", "/wallet/alert", { min_minor: 2000 })).body).toEqual({ min_minor: 2000, linked: false });
    await call("POST", "/wallet/messages", { messages: [msg(1, "25.00")] });
    expect(sent).toHaveLength(0);
    await call("POST", "/wallet/messages", { messages: [msg(2, "15.00")] });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "low_balance", data: { amount_minor: 1500, min_minor: 2000, account_name: "MTN MoMo" } });
    await call("POST", "/wallet/messages", { messages: [msg(3, "10.00")] });
    expect(sent).toHaveLength(1);
    await call("POST", "/wallet/messages", { messages: [msg(4, "40.00")] });
    await call("POST", "/wallet/messages", { messages: [msg(5, "19.00")] });
    expect(sent).toHaveLength(2);
    expect((await call("GET", "/wallet/alert")).body.alert).toEqual({ min_minor: 2000 });
    expect((await call("DELETE", "/wallet/alert")).status).toBe(200);
    expect((await call("GET", "/wallet/alert")).body.alert).toBeNull();
  });
  it("understands it said plainly", () => {
    expect(balanceAlertIn("Tell me when my balance is below 20 cedis")).toEqual({ set: 2000 });
    expect(balanceAlertIn("alert me if my MoMo balance goes under GHS 50.50")).toEqual({ set: 5050 });
    expect(balanceAlertIn("low balance alert of 30")).toEqual({ set: 3000 });
    expect(balanceAlertIn("my balance alert")).toEqual({ show: true });
    expect(balanceAlertIn("remove my balance alert")).toEqual({ remove: true });
    expect(balanceAlertIn("show my balance")).toBeNull();
  });
});

describe("linking the MoMo wallet's number", () => {
  function linkSetup(opts: { sendText?: boolean } = {}) {
    const db = openDatabase();
    db.prepare("INSERT INTO users (id, display_name, created_at, phone_e164) VALUES ('u1', 'A', '2026-12-01T00:00:00Z', '+233244001250')").run();
    const texts: Array<{ to: string; text: string }> = [];
    let t = Date.parse("2026-12-25T10:00:00Z");
    const api = createWalletApi({ db, authenticate: () => "u1", now: () => new Date(t), ...(opts.sendText !== false ? { sendText: async (to: string, text: string) => void texts.push({ to, text }) } : {}), revealCode: opts.sendText === false });
    const call = async (method: string, path: string, body?: unknown) => (await api({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
    return { call, texts, later: (min: number) => (t += min * 60_000) };
  }
  it("the number they signed in with is linked straight away", async () => {
    const { call, texts } = linkSetup();
    expect((await call("POST", "/wallet/link", { phone: "024 400 1250", network: "mtn" })).body).toMatchObject({ verified: true, link: { national: "0244001250", network: "mtn", verified: true } });
    expect(texts).toHaveLength(0);
    expect((await call("GET", "/wallet")).body).toMatchObject({ linked: true, link: { national: "0244001250", verified: true } });
  });
  it("another number gets a code by text; wrong codes, expiry and the daily limit are enforced", async () => {
    const { call, texts, later } = linkSetup();
    expect((await call("POST", "/wallet/link", { phone: "0201234567", network: "telecel" })).body).toMatchObject({ verified: false, sent: true });
    expect(texts[0]!.to).toBe("+233201234567");
    const code = /(\d{6})/.exec(texts[0]!.text)![1]!;
    expect((await call("GET", "/wallet")).body.link).toEqual({ national: "0201234567", network: "telecel", verified: false });
    expect((await call("POST", "/wallet/link/verify", { code: code === "000000" ? "111111" : "000000" })).body.error).toBe("wrong_code");
    expect((await call("POST", "/wallet/link/verify", { code })).body).toMatchObject({ verified: true, link: { verified: true } });
    // A fresh code expires after 10 minutes.
    await call("POST", "/wallet/link", { phone: "0201234567" });
    later(11);
    expect((await call("POST", "/wallet/link/verify", { code: /(\d{6})/.exec(texts[1]!.text)![1]! })).body.error).toBe("code_expired");
    await call("POST", "/wallet/link", { phone: "0201234567" });
    expect((await call("POST", "/wallet/link", { phone: "0201234567" })).body.error).toBe("too_many_codes");
    // Unlinking removes the number too.
    await call("DELETE", "/wallet");
    expect((await call("GET", "/wallet")).body).toMatchObject({ linked: false, link: null });
  });
  it("before launch without SMS, the code is shown on screen (like sign-in)", async () => {
    const { call } = linkSetup({ sendText: false });
    const r = (await call("POST", "/wallet/link", { phone: "0201234567" })).body;
    expect(r.code).toMatch(/^\d{6}$/);
    expect((await call("POST", "/wallet/link/verify", { code: r.code })).body.verified).toBe(true);
  });
});
