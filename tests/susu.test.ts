/** Susu: group contributions the person keeps count of, by hand or from MoMo messages. */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import type { ApiRequest } from "../src/server/http.js";
import { createSusuApi } from "../src/server/susu.js";
import { createWalletApi } from "../src/server/wallet.js";

let clock = new Date("2026-12-24T09:00:00Z");
function setup() {
  clock = new Date("2026-12-24T09:00:00Z");
  const db = openDatabase();
  for (const u of ["u1", "u2"]) db.prepare("INSERT INTO users (id, display_name, created_at) VALUES (?, 'A', '2026-12-01T00:00:00Z')").run(u);
  const as = (user: string) => {
    const susu = createSusuApi({ db, authenticate: () => user, now: () => clock });
    const wallet = createWalletApi({ db, authenticate: () => user, now: () => clock });
    return async (method: string, path: string, body?: unknown) =>
      (await (path.startsWith("/wallet") ? wallet : susu)({ method, path, query: {}, headers: {}, body } as ApiRequest)) as { status: number; body: any };
  };
  return { call: as("u1"), other: as("u2") };
}
const momo = (body: string, at: string) => ({ messages: [{ body, sender: "MobileMoney", at, source: "phone" }] });

describe("susu", () => {
  it("started, paid into, paid out, changed by the same name, private to the person, removed", async () => {
    const { call, other } = setup();
    const made = await call("POST", "/susu", { name: "Market women", amount_minor: 5000, frequency: "weekly", collector: "Auntie Akos", payout_on: "2027-03-01" });
    expect(made.status).toBe(201);
    const id = made.body.susu.id;
    await call("POST", `/susu/${id}/contributions`, { amount_minor: 5000 });
    const two = await call("POST", `/susu/${id}/contributions`, { amount_minor: 5000 });
    expect(two.body.susu).toMatchObject({ paid_in_minor: 10000, contributions: 2, paid_out_minor: null });
    const changed = await call("POST", "/susu", { name: "market women", amount_minor: 6000, frequency: "weekly" });
    expect(changed.body).toMatchObject({ updated: true, susu: { id, amount_minor: 6000, collector: "Auntie Akos", payout_on: "2027-03-01" } });
    const out = await call("POST", `/susu/${id}/payout`, { amount_minor: 60000 });
    expect(out.body.susu).toMatchObject({ paid_out_minor: 60000 });
    expect((await other("GET", "/susu")).body).toEqual({ susu: [] });
    expect((await other("POST", `/susu/${id}/contributions`, { amount_minor: 1 })).status).toBe(404);
    expect((await call("POST", "/susu", { name: "x", amount_minor: 100, frequency: "yearly" })).status).toBe(400);
    expect((await call("DELETE", `/susu/${id}`)).body).toEqual({ removed: true });
    expect((await call("GET", "/susu")).body.susu).toEqual([]);
  });

  it("a MoMo payment to the collector counts once; money in, or someone else, doesn't", async () => {
    const { call } = setup();
    const id = (await call("POST", "/susu", { name: "Office susu", amount_minor: 2000, frequency: "weekly", collector: "Akos" })).body.susu.id;
    clock = new Date("2026-12-24T12:00:00Z");
    const paid = "Payment made for GHS 20.00 to AKOSUA MENSAH AKOS. Current Balance: GHS 110.00. Transaction ID: 61234567101.";
    await call("POST", "/wallet/messages", momo(paid, "2026-12-24T11:00:00Z"));
    await call("POST", "/wallet/messages", momo(paid, "2026-12-24T11:00:00Z"));
    await call("POST", "/wallet/messages", momo("Payment received for GHS 20.00 from AKOS. Current Balance: GHS 130.00. Transaction ID: 61234567102.", "2026-12-24T11:10:00Z"));
    await call("POST", "/wallet/messages", momo("Payment made for GHS 15.00 to KOFI BOATENG. Current Balance: GHS 95.00. Transaction ID: 61234567103.", "2026-12-24T11:20:00Z"));
    const [s] = (await call("GET", "/susu")).body.susu;
    expect(s).toMatchObject({ id, paid_in_minor: 2000, contributions: 1 });
  });
});
