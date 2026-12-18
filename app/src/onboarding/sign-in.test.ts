/** Onboarding against the dev API: the code comes from the server and a session is kept. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase } from "../../../src/db/index.js";
import { sessionAuthenticator } from "../../../src/server/auth.js";
import { createDevServer, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { ApiClient } from "../api/client";
import { parsePhone } from "./flow";
import { LocalSignIn, ServerSignIn, SESSION_KEY } from "./sign-in";

let server: Server;
let base: string;

beforeEach(async () => {
  const db = openDatabase();
  seedDemoData(db, new Date());
  server = await serve(createDevServer(db, sessionAuthenticator(db)).handler, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

it("signs in on the server and keeps a session that opens the user's data", async () => {
  const saved = new Map<string, string>();
  const signIn = new ServerSignIn(new ApiClient(base), { setItem: (k, v) => void saved.set(k, v) });
  const phone = parsePhone("024 412 3456")!;
  const sent = await signIn.sendCode(phone);
  if (!sent.ok) throw new Error(sent.message);
  expect(await signIn.verify(phone, sent.demoCode === "000000" ? "111111" : "000000", "en")).toMatchObject({ ok: false, result: "wrong" });
  expect(await signIn.verify(phone, sent.demoCode!, "en")).toEqual({ ok: true });
  const token = saved.get(SESSION_KEY)!;
  const accounts = await new ApiClient(base, { Authorization: `Bearer ${token}` }).call<{ accounts: unknown[] }>("GET", "/accounts");
  expect(accounts.ok && accounts.body.accounts).toHaveLength(4);
});

it("the local demo checks the code on the device", async () => {
  const signIn = new LocalSignIn();
  const phone = parsePhone("0558800487")!;
  const sent = await signIn.sendCode(phone);
  if (!sent.ok) throw new Error();
  expect((await signIn.verify(phone, sent.demoCode!, "en")).ok).toBe(true);
});

it("against the real-mode server: no code on screen, it comes by SMS; uninvited numbers are refused", async () => {
  const { createLiveApi } = await import("../../../src/server/live.js");
  const { MockProvider } = await import("../../../src/provider/mock.js");
  const { DEMO_PROVIDERS } = await import("../../../src/provider/demo-data.js");
  const db = openDatabase();
  const texts: string[] = [];
  const sms = { name: "test SMS", send: async (_to: string, text: string) => void texts.push(text) };
  const env = { VF_INVITED_PHONES: "0558800487" };
  const live = await serve(createLiveApi(db, sessionAuthenticator(db), { sms, providers: { p: { adapter: new MockProvider(DEMO_PROVIDERS[0]!), fee: () => 0 as never } } }, { env }).handler, 0);
  try {
    const client = new ApiClient(`http://127.0.0.1:${(live.address() as AddressInfo).port}`);
    const signIn = new ServerSignIn(client, { setItem: () => undefined });
    expect(await signIn.sendCode(parsePhone("0201234567")!)).toMatchObject({ ok: false, error: "not_invited" });
    const phone = parsePhone("0558800487")!;
    expect(await signIn.sendCode(phone)).toEqual({ ok: true, demoCode: null });
    const code = /\b(\d{6})\b/.exec(texts[0]!)![1]!;
    expect(await signIn.verify(phone, code, "en")).toEqual({ ok: true });
  } finally {
    await new Promise<void>((resolve) => live.close(() => resolve()));
  }
});
