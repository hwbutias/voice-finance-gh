/** The dev server: simulated "money arrived" notices feeding automation. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.js";
import { cedis } from "../src/money.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../src/server/dev.js";
import { serve } from "../src/server/http.js";

let server: Server;
let base: string;

beforeEach(async () => {
  const db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === "Bearer t" ? DEMO_USER : null));
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

const call = async (method: string, path: string, body?: unknown, token: string | null = "t") => {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as any };
};

async function activeRule() {
  const created = await call("POST", "/automation/rules", {
    name: "Wallet Balance Protection",
    source_account_id: "mtn-momo-main",
    destination_account_id: "gcb-savings",
    max_balance_minor: cedis(1_000),
    daily_limit_minor: cedis(5_000),
  });
  const id = created.body.rules[0].id as string;
  await call("POST", `/automation/rules/${id}/activate`, { mandate_expires_at: new Date(Date.now() + 86_400_000).toISOString() });
  return id;
}

describe("dev notices", () => {
  it("money arriving updates the balance and runs the rule once; a resent notice is ignored", async () => {
    await activeRule();
    const before = (await call("GET", "/balances")).body.accounts.find((a: any) => a.account_id === "mtn-momo-main").available_minor;

    const first = await call("POST", "/dev/incoming", { account_id: "mtn-momo-main", amount_minor: cedis(4_000) });
    expect(first.body).toMatchObject({ duplicate: false, balance_after_minor: before + cedis(4_000) });
    expect(first.body.executions).toHaveLength(1);
    expect(first.body.executions[0].status).toBe("planned");

    const again = await call("POST", "/dev/incoming/resend-last");
    expect(again.body).toMatchObject({ duplicate: true, executions: [], event_id: first.body.event_id });
    expect((await call("GET", "/automation/rules")).body.executions).toHaveLength(1);
  });

  it("nothing to resend before any notice; sign-in required", async () => {
    expect((await call("POST", "/dev/incoming/resend-last")).status).toBe(404);
    expect((await call("POST", "/dev/incoming/resend-last", undefined, null)).status).toBe(401);
  });
});

describe("dev agent routes", () => {
  it("the network can answer only the signed-in agent's own transactions", async () => {
    expect((await call("POST", "/dev/agent/transactions/agt_not_mine/confirmed")).status).toBe(404);
    const started = await fetch(base + "/agent/transactions", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json", "idempotency-key": "dev-agent-key-1" },
      body: JSON.stringify({ kind: "cash_in", network: "mtn", customer_phone: "0558800487", amount_minor: cedis(100) }),
    }).then((r) => r.json() as Promise<{ id: string }>);
    expect((await call("POST", `/dev/agent/transactions/${started.id}/confirmed`)).status).toBe(200);
    expect((await call("POST", `/dev/agent/transactions/${started.id}/confirmed`, undefined, null)).status).toBe(401);
  });
});
