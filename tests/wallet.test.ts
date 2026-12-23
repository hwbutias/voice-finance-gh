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
