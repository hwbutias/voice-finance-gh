/** Who owes the person money and whom they owe, paid down by hand or by MoMo messages. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createDebtsApi, sameName } from "../src/server/debts.js";
import { createWalletApi } from "../src/server/wallet.js";

let clock = new Date("2026-12-24T09:00:00Z");
function setup() {
  clock = new Date("2026-12-24T09:00:00Z");
  const db = openDatabase();
  for (const u of ["u1", "u2"]) db.prepare("INSERT INTO users (id, display_name, created_at) VALUES (?, 'A', '2026-12-01T00:00:00Z')").run(u);
  const as = (user: string) => {
    const debts = createDebtsApi({ db, authenticate: () => user, now: () => clock });
    const wallet = createWalletApi({ db, authenticate: () => user, now: () => clock });
    return async (method: string, path: string, body?: unknown) =>
      (await (path.startsWith("/wallet") ? wallet : debts)({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
  };
  return { db, call: as("u1"), other: as("u2") };
}
const momo = (body: string, at: string) => ({ messages: [{ body, sender: "MobileMoney", at, source: "phone" }] });

describe("who owes me, and whom I owe", () => {
  it("adds to the same person's open record, pays down by hand, settles when all paid", async () => {
    const { call, other } = setup();
    const a = await call("POST", "/debts", { name: "Ama", direction: "owed_to_me", amount_minor: 5000 });
    expect(a.status).toBe(201);
    const again = await call("POST", "/debts", { name: "ama", direction: "owed_to_me", amount_minor: 2000 });
    expect(again.body).toMatchObject({ added: true, debt: { amount_minor: 7000 } });
    await call("POST", "/debts", { name: "Kofi", direction: "i_owe", amount_minor: 1000 });
    const id = a.body.debt.id;
    const part = await call("POST", `/debts/${id}/payments`, { amount_minor: 2000 });
    expect(part.body).toMatchObject({ paid_minor: 2000, debt: { paid_minor: 2000, settled_at: null } });
    // Paying more than is left counts only what was left.
    const rest = await call("POST", `/debts/${id}/payments`, { amount_minor: 9000 });
    expect(rest.body.paid_minor).toBe(5000);
    expect(rest.body.debt.settled_at).not.toBeNull();
    expect((await call("POST", `/debts/${id}/payments`, { amount_minor: 100 })).status).toBe(409);
    const list = (await call("GET", "/debts")).body;
    expect(list.open.map((d: any) => d.name)).toEqual(["Kofi"]);
    expect(list.settled.map((d: any) => d.name)).toEqual(["Ama"]);
    // Nobody else sees them or can change them.
    expect((await other("GET", "/debts")).body).toEqual({ open: [], settled: [] });
    expect((await other("DELETE", `/debts/${id}`)).status).toBe(404);
    expect((await call("DELETE", `/debts/${id}`)).body).toEqual({ removed: true });
  });

  it("a MoMo message from the person who owes pays it down, once; money out to someone I owe too", async () => {
    const { call } = setup();
    const ama = (await call("POST", "/debts", { name: "Ama", direction: "owed_to_me", amount_minor: 5000 })).body.debt;
    const kofi = (await call("POST", "/debts", { name: "Kofi Boateng", direction: "i_owe", amount_minor: 2000 })).body.debt;
    clock = new Date("2026-12-24T12:00:00Z");
    const received = "Payment received for GHS 30.00 from AMA MENSAH. Current Balance: GHS 130.00. Transaction ID: 61234567001.";
    await call("POST", "/wallet/messages", momo(received, "2026-12-24T11:00:00Z"));
    // The same message again (phone and paste) isn't counted twice.
    await call("POST", "/wallet/messages", momo(received, "2026-12-24T11:00:00Z"));
    await call("POST", "/wallet/messages", momo("Payment made for GHS 20.00 to KOFI BOATENG. Current Balance: GHS 110.00. Transaction ID: 61234567002.", "2026-12-24T11:30:00Z"));
    const list = (await call("GET", "/debts")).body;
    expect(list.open.find((d: any) => d.id === ama.id)).toMatchObject({ paid_minor: 3000, settled_at: null });
    expect(list.settled.find((d: any) => d.id === kofi.id)).toMatchObject({ paid_minor: 2000 });
  });

  it("never guesses: two people with the name, or a message from before the record, pay nothing", async () => {
    const { call } = setup();
    // An old message (before the record was written) is history, not a payment.
    await call("POST", "/debts", { name: "Esi", direction: "owed_to_me", amount_minor: 4000 });
    await call("POST", "/wallet/messages", momo("Payment received for GHS 40.00 from ESI ADU. Current Balance: GHS 90.00. Transaction ID: 61234567010.", "2026-12-20T08:00:00Z"));
    // Two different Amas owe me: the message can't say which.
    await call("POST", "/debts", { name: "Ama", direction: "owed_to_me", amount_minor: 1000 });
    await call("POST", "/debts", { name: "Ama Mensah", direction: "owed_to_me", amount_minor: 1000 });
    clock = new Date("2026-12-24T12:00:00Z");
    await call("POST", "/wallet/messages", momo("Payment received for GHS 10.00 from AMA MENSAH. Current Balance: GHS 100.00. Transaction ID: 61234567011.", "2026-12-24T11:00:00Z"));
    const list = (await call("GET", "/debts")).body;
    expect(list.open.every((d: any) => d.paid_minor === 0)).toBe(true);
  });

  it("names match word for word, not inside other words", () => {
    expect(sameName("Ama", "AMA MENSAH")).toBe(true);
    expect(sameName("Kofi Boateng", "KOFI BOATENG")).toBe(true);
    expect(sameName("Ama", "AMANDA OWUSU")).toBe(false);
    expect(sameName("Kofi Mensah", "KOFI BOATENG")).toBe(false);
  });
});

import { createMoneyCheckApi } from "../src/server/money-check.js";

describe("did someone really send me money?", () => {
  it("answers only from the linked MoMo messages: by name, by amount, within 60 days", async () => {
    const { db, call } = setup();
    const check = createMoneyCheckApi({ db, authenticate: () => "u1", now: () => new Date("2026-12-24T12:00:00Z") });
    const ask = async (query: Record<string, string>) => ((await check({ method: "GET", path: "/wallet-check", query, headers: {}, body: undefined } as ApiRequest)) as { body: any }).body;
    expect(await ask({ name: "Kofi" })).toEqual({ linked: false, matches: [] });
    clock = new Date("2026-12-24T12:00:00Z");
    await call("POST", "/wallet/messages", momo("Payment received for GHS 200.00 from KOFI BOATENG. Current Balance: GHS 300.00. Transaction ID: 61234567100.", "2026-12-24T10:00:00Z"));
    await call("POST", "/wallet/messages", momo("Payment received for GHS 15.00 from ESI ADU. Current Balance: GHS 315.00. Transaction ID: 61234567101.", "2026-09-01T10:00:00Z"));
    await call("POST", "/wallet/messages", momo("Payment made for GHS 200.00 to KOFI BOATENG. Current Balance: GHS 100.00. Transaction ID: 61234567102.", "2026-12-24T11:00:00Z"));
    const yes = await ask({ name: "Kofi", amount_minor: "20000" });
    expect(yes.linked).toBe(true);
    expect(yes.matches).toEqual([{ network: "mtn", amount_minor: 20000, counterparty: "KOFI BOATENG", txn_id: "61234567100", message_at: "2026-12-24T10:00:00.000Z", source: "phone" }]);
    // Wrong amount, money out, or too old: no.
    expect((await ask({ name: "Kofi", amount_minor: "50000" })).matches).toEqual([]);
    expect((await ask({ name: "Esi" })).matches).toEqual([]);
    expect((await ask({ amount_minor: "20000" })).matches).toHaveLength(1);
  });
});
