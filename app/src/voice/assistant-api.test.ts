/**
 * Typed request end to end: browser session → dev API → assistant endpoint
 * (with a stand-in AI service) → draft → payment prepared over the API.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase, TransactionRepository, type Database } from "../../../src/db/index.js";
import type { Interpreter, InterpretInput } from "../../../src/server/assistant.js";
import { createDemoInterpreter } from "../../../src/server/demo-interpreter.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiClient } from "../api/client";
import { ApiTextAssistant } from "./assistant";
import { ApiGateway } from "./gateway";
import { VoiceSession } from "./session";

const TOKEN = "test-token-0123456789abcdef0123456789";
const auth = { Authorization: `Bearer ${TOKEN}` };
let db: Database;
let server: Server;
let base: string;
const heard: InterpretInput[] = [];

const interpreter: Interpreter = {
  kind: "demo_rules",
  async interpret(input) {
    heard.push(input);
    return {
      ok: true,
      proposal: {
        intent: "money_transfer",
        language: "en",
        amount_cedis: "20",
        source_account_id: "mtn-momo-main",
        recipient: { type: "phone_number", phone_number: "055 880 0487" },
        reference: null,
      },
    };
  },
};

beforeEach(async () => {
  heard.length = 0;
  db = openDatabase();
  seedDemoData(db, new Date());
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null), { interpreter });
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

it("a typed request fills the confirmation card; the payment waits for the user", async () => {
  const s = new VoiceSession({ delay: async () => {}, gateway: new ApiGateway(base, auth), assistant: new ApiTextAssistant(new ApiClient(base, auth)) });
  await s.ask("Send 20 cedis to 055 880 0487 from my MTN");
  const state = s.getState();
  expect(heard[0]?.text).toBe("Send 20 cedis to 055 880 0487 from my MTN");
  expect(state.phase).toBe("prepared");
  expect(state.prepared).toMatchObject({ amount: 2000, recipientName: "Ama Mensah" });
  const saved = new TransactionRepository(db).get(state.transaction!.id);
  expect(saved?.transaction.status).toBe("awaiting_confirmation");
  expect(saved?.transaction.details.sourceAccountId).toBe("mtn-momo-main");
});

it("without an AI service the server says so, and the session explains", async () => {
  server.close();
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null));
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const s = new VoiceSession({ delay: async () => {}, gateway: new ApiGateway(base, auth), assistant: new ApiTextAssistant(new ApiClient(base, auth)) });
  await s.ask("Send Ama 20");
  expect(s.getState().messages.at(-1)).toEqual({ from: "assistant", message: { kind: "assistant_error", error: "assistant_unavailable" } });
});

it("with the free demo rules: a balance question is answered from the server, read-only", async () => {
  server.close();
  const { handler } = createDevServer(db, (r) => (r.headers.authorization === `Bearer ${TOKEN}` ? DEMO_USER : null), { interpreter: createDemoInterpreter() });
  server = await serve(handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const assistant = new ApiTextAssistant(new ApiClient(base, auth));
  expect(await assistant.kind()).toBe("demo_rules");
  const s = new VoiceSession({ delay: async () => {}, gateway: new ApiGateway(base, auth), assistant });
  await s.ask("How much is in my MTN?");
  expect(s.getState().messages.at(-1)).toEqual({ from: "assistant", message: { kind: "balances", lines: [{ name: "MTN MoMo", available: 125_000 }], total: null } });
  expect(s.getState().transaction).toBeNull();
});
