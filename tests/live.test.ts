/** Real mode: real providers only, SMS sign-in for invited numbers, no demo data or stand-ins. */
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "../src/db/index.js";
import { pesewas } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import { sessionAuthenticator } from "../src/server/auth.js";
import { seedDemoData } from "../src/server/dev.js";
import type { ApiRequest, Handler } from "../src/server/http.js";
import { createLiveApi, hasDemoData, invitedPhones, liveProblems, liveProviderProblems, liveServicesFromEnv, signInText, type LiveServices, type SmsSender } from "../src/server/live.js";

const INVITED = "0558800487";
const READY_ENV = { VF_INVITED_PHONES: `${INVITED}, 024 412 3456`, VF_BACKUP_DIR: "/backups", VF_BACKUP_KEY: "k", PUBLIC_URL: "https://pay.example.com" };

/** Test stand-ins for the real services (the real ones come from the provider's documentation). */
class FakeSms implements SmsSender {
  readonly name = "test SMS";
  sent: Array<{ to: string; text: string }> = [];
  failNext = false;
  async send(to: string, text: string) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("network down");
    }
    this.sent.push({ to, text });
  }
}
const provider = () => ({ adapter: new MockProvider(DEMO_PROVIDERS[0]!), fee: () => pesewas(0) });

let clock: Date;
let db: Database;
let sms: FakeSms;
let handler: Handler;

const call = async (method: string, path: string, body?: unknown, token?: string) =>
  (await handler({ method, path, query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as ApiRequest)) as { status: number; body: any };

beforeEach(() => {
  clock = new Date("2026-12-18T10:00:00Z");
  db = openDatabase();
  sms = new FakeSms();
  const services: LiveServices = { sms, providers: { [DEMO_PROVIDERS[0]!.providerId]: provider() } };
  handler = createLiveApi(db, sessionAuthenticator(db, () => clock), services, { env: READY_ENV, now: () => clock }).handler;
});

const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)![1]!;

describe("what real mode needs before it starts", () => {
  it("lists everything missing, in plain words", async () => {
    const problems = liveProblems({}, await liveServicesFromEnv({}));
    expect(problems).toHaveLength(5);
    expect(problems.join("\n")).toMatch(/VF_INVITED_PHONES is empty[\s\S]*SMS service[\s\S]*payment provider[\s\S]*Backups[\s\S]*PUBLIC_URL/);
  });

  it("is ready only when every real service is there", () => {
    expect(liveProblems(READY_ENV, { sms, providers: { p: provider() } })).toEqual([]);
    expect(liveProblems({ ...READY_ENV, PUBLIC_URL: "http://pay.example.com" }, { sms, providers: { p: provider() } })).toHaveLength(1);
  });

  it("reads the invite list and reports numbers it can't read, without showing them", () => {
    const r = invitedPhones("0558800487, +233 24 412 3456, 12345");
    expect([...r.phones]).toEqual(["+233558800487", "+233244123456"]);
    expect(liveProblems({ ...READY_ENV, VF_INVITED_PHONES: "0558800487, 12345" }, { sms, providers: { p: provider() } })).toEqual([
      "VF_INVITED_PHONES has entries that aren't Ghana mobile numbers: 1 of them.",
    ]);
  });

  it("refuses a stand-in provider whose approval prompt is simulated", async () => {
    expect(await liveProviderProblems({ sms, providers: { "demo-mtn": provider() } })).toEqual([
      "Provider demo-mtn is a stand-in (its approval prompt is simulated), not a real provider.",
    ]);
  });

  it("spots a database with development demo data", () => {
    expect(hasDemoData(db)).toBe(false);
    seedDemoData(db, clock);
    expect(hasDemoData(db)).toBe(true);
  });
});

describe("signing in for real", () => {
  it("sends the code by SMS only, never in the response", async () => {
    const r = await call("POST", "/auth/register", { phone: INVITED });
    expect(r.status).toBe(202);
    expect(r.body.demo_code).toBeUndefined();
    expect(sms.sent).toHaveLength(1);
    expect(sms.sent[0]!.to).toBe("+233558800487");
    expect(sms.sent[0]!.text).toBe(signInText(codeIn(sms.sent[0]!.text), READY_ENV.PUBLIC_URL));
    expect(sms.sent[0]!.text.endsWith(`@pay.example.com #${codeIn(sms.sent[0]!.text)}`)).toBe(true);
    const v = await call("POST", "/auth/verify", { phone: INVITED, code: codeIn(sms.sent[0]!.text), device: "Phone" });
    expect(v.status).toBe(200);
    expect(v.body.user.new_user).toBe(true);
    // A new person starts empty: no demo accounts, activity or rules.
    expect((await call("GET", "/accounts", undefined, v.body.token)).body.accounts).toEqual([]);
    expect((await call("GET", "/transactions", undefined, v.body.token)).body.transactions).toEqual([]);
  });

  it("refuses numbers that aren't invited, and sends them nothing", async () => {
    const r = await call("POST", "/auth/register", { phone: "0201234567" });
    expect(r).toMatchObject({ status: 403, body: { error: "not_invited" } });
    expect(sms.sent).toEqual([]);
  });

  it("if the SMS can't be sent, says so and the code can't be used", async () => {
    sms.failNext = true;
    const r = await call("POST", "/auth/register", { phone: INVITED });
    expect(r).toMatchObject({ status: 502, body: { error: "sms_failed" } });
    expect(db.prepare("SELECT COUNT(*) AS n FROM sign_in_codes").get()).toEqual({ n: 0 });
    // Trying again later works.
    clock = new Date(clock.getTime() + 31_000);
    expect((await call("POST", "/auth/register", { phone: INVITED })).status).toBe(202);
  });

  it("the SMS never asks for a PIN or anything back", () => {
    expect(signInText("123456")).not.toMatch(/PIN|password|reply/i);
  });

  it("fits in one SMS and ends with the one-tap fill line for the site only", () => {
    const text = signInText("123456", "https://voice-finance-test.onrender.com");
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text.split("\n").at(-1)).toBe("@voice-finance-test.onrender.com #123456");
    expect(signInText("123456", "http://insecure.example")).not.toContain("@");
  });
});

describe("nothing simulated", () => {
  it("has no development routes", async () => {
    const s = await signIn();
    expect((await call("POST", "/dev/incoming", { account_id: "x", amount_minor: 100 }, s)).status).toBe(404);
  });

  it("features still on sample data say they aren't available yet", async () => {
    const s = await signIn();
    for (const path of ["/bills/billers", "/cash/agents", "/admin/me", "/agent/reconciliations", "/automation/rules"]) {
      const r = await call("GET", path, undefined, s);
      expect(r, path).toMatchObject({ status: 503, body: { error: "not_live_yet" } });
    }
  });
});

async function signIn(): Promise<string> {
  await call("POST", "/auth/register", { phone: INVITED });
  return (await call("POST", "/auth/verify", { phone: INVITED, code: codeIn(sms.sent.at(-1)!.text) })).body.token;
}

describe("before launch (VF_PRELAUNCH=1)", () => {
  const PRE = { VF_PRELAUNCH: "1", SITE_PASSWORD: "a-long-site-password", PUBLIC_URL: "https://pay.example.com" };

  it("needs only the site password and PUBLIC_URL: no payment partner, and never test money", () => {
    expect(liveProblems(PRE, { sms: null, providers: { p: provider() } })).toEqual([]);
    expect(liveProblems(PRE, { sms: null, providers: {} })).toEqual([]);
    expect(liveProblems({ ...PRE, SITE_PASSWORD: "" }, { sms: null, providers: { p: provider() } }).join()).toMatch(/SITE_PASSWORD/);
  });

  it("without SMS shows the code on screen, to any Ghana number when no invite list is set", async () => {
    const h = createLiveApi(db, sessionAuthenticator(db, () => clock), { sms: null, providers: { p: provider() } }, { env: PRE, now: () => clock }).handler;
    const r = (await h({ method: "POST", path: "/auth/register", query: {}, headers: {}, body: { phone: "+233244123456" } } as ApiRequest)) as { status: number; body: any };
    expect(r.status).toBe(202);
    expect(r.body.demo_code).toMatch(/^\d{6}$/);
  });

  it("keeps the invite list when one is set, and sends by SMS when SMS is connected", async () => {
    const h = createLiveApi(db, sessionAuthenticator(db, () => clock), { sms, providers: { p: provider() } }, { env: { ...PRE, VF_INVITED_PHONES: INVITED }, now: () => clock }).handler;
    const no = (await h({ method: "POST", path: "/auth/register", query: {}, headers: {}, body: { phone: "+233244123456" } } as ApiRequest)) as { status: number };
    expect(no.status).toBe(403);
    const yes = (await h({ method: "POST", path: "/auth/register", query: {}, headers: {}, body: { phone: "+233558800487" } } as ApiRequest)) as { status: number; body: any };
    expect(yes.status).toBe(202);
    expect(yes.body.demo_code).toBeUndefined();
    expect(sms.sent).toHaveLength(1);
  });

  it("without the setting, real mode is unchanged: no SMS stops the start", () => {
    expect(() => createLiveApi(db, sessionAuthenticator(db), { sms: null, providers: {} }, { env: READY_ENV })).toThrow(/SMS/);
  });
});
