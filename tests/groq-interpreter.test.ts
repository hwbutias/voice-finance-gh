import { describe, expect, it } from "vitest";
import { GROQ_MODEL, GROQ_SECOND_MODEL, GROQ_URL, createGroqInterpreter, createGroqOnly, groqInterpreterFromEnv, groqSchema, rulesAreSure } from "../src/server/groq-interpreter.js";

const accounts = [{ id: "mtn-momo-main", name: "MTN MoMo", kind: "mobile_money" as const }];
const proposal = (overrides: Record<string, unknown> = {}) => ({
  intent: "money_transfer",
  language: "en",
  amount_cedis: "20",
  source_account_id: null,
  source_preference: null,
  recipient: { type: "contact_name", name: "Ama" },
  reference: null,
  rule: null,
  rule_action: null,
  ...overrides,
});
const ok = (content: unknown, finish = "stop") =>
  new Response(JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: finish }] }), { status: 200 });

function fakeFetch(...answers: Array<Response | Error>) {
  const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    const next = answers.shift() ?? new Response("{}", { status: 500 });
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe("Groq assistant", () => {
  it("asks Groq for a schema-shaped draft, with the key only in the Authorization header", async () => {
    const f = fakeFetch(ok({ requests: [proposal()] }));
    const out = await createGroqOnly({ apiKey: "gsk_test", fetch: f.fn }).interpret({ text: "abeg give Ama twenty cedis", accounts });
    expect(out).toEqual({ ok: true, proposal: { requests: [proposal()] } });
    const [call] = f.calls;
    expect(call!.url).toBe(GROQ_URL);
    expect((call!.init.headers as Record<string, string>).authorization).toBe("Bearer gsk_test");
    expect(call!.body.model).toBe(GROQ_MODEL);
    expect(call!.body.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
    expect(JSON.stringify(call!.body.messages)).not.toContain("gsk_test");
  });

  it("retries once in JSON mode when the schema is refused (400)", async () => {
    const f = fakeFetch(new Response("{}", { status: 400 }), ok({ requests: [proposal()] }));
    const out = await createGroqOnly({ apiKey: "k", fetch: f.fn }).interpret({ text: "send Ama 20", accounts });
    expect(out.ok).toBe(true);
    expect(f.calls[1]!.body.response_format).toEqual({ type: "json_object" });
  });

  it("over the free limit is 'busy'; no network is 'unavailable'; bad JSON is 'incomplete'", async () => {
    expect(await createGroqOnly({ apiKey: "k", secondModel: null, fetch: fakeFetch(new Response("{}", { status: 429 })).fn }).interpret({ text: "x", accounts })).toEqual({ ok: false, reason: "busy" });
    expect(await createGroqOnly({ apiKey: "k", fetch: fakeFetch(new TypeError("fetch failed")).fn }).interpret({ text: "x", accounts })).toEqual({ ok: false, reason: "unavailable" });
    expect(await createGroqOnly({ apiKey: "k", fetch: fakeFetch(ok("not json")).fn }).interpret({ text: "x", accounts })).toEqual({ ok: false, reason: "incomplete" });
    expect(await createGroqOnly({ apiKey: "k", fetch: fakeFetch(ok({ requests: [] }, "length")).fn }).interpret({ text: "x", accounts })).toEqual({ ok: false, reason: "incomplete" });
  });

  it("over the limit on the first model, the second is asked", async () => {
    const f = fakeFetch(new Response("{}", { status: 429 }), ok({ requests: [proposal()] }));
    expect((await createGroqOnly({ apiKey: "k", fetch: f.fn }).interpret({ text: "x", accounts })).ok).toBe(true);
    expect(f.calls.map((c) => c.body.model)).toEqual([GROQ_MODEL, GROQ_SECOND_MODEL]);
  });

  it("the schema sent to Groq allows null where an optional choice wasn't made", () => {
    expect(groqSchema({ anyOf: [{ type: "null" }, { type: "string", enum: ["cheapest"] }], description: "d" })).toEqual({ type: ["string", "null"], enum: ["cheapest", null], description: "d" });
    expect(JSON.stringify(groqSchema({ a: { anyOf: [{ type: "null" }, { type: "string", enum: ["x"] }] } }))).not.toContain("anyOf");
  });

  it("clear requests are answered by the rules, without using Groq's allowance", async () => {
    const f = fakeFetch();
    const out = await createGroqInterpreter({ apiKey: "k", fetch: f.fn }).interpret({ text: "Send Ama 20 cedis", accounts });
    expect(out).toMatchObject({ ok: true, proposal: { requests: [{ intent: "money_transfer", amount_cedis: "20" }] } });
    expect(f.calls).toHaveLength(0);
    expect(rulesAreSure({ requests: [proposal({ amount_cedis: null })] }, ["mtn-momo-main"])).toBe(false);
    expect(rulesAreSure({ requests: [proposal({ intent: "help_request", amount_cedis: null, recipient: null })] }, ["mtn-momo-main"])).toBe(false);
  });

  it("phone numbers never reach Groq, and come back in the draft", async () => {
    const f = fakeFetch(ok({ requests: [proposal({ recipient: { type: "phone_number", phone_number: "[NUMBER_1]" } })] }));
    const out = await createGroqInterpreter({ apiKey: "k", fetch: f.fn }).interpret({ text: "abeg help me sort fifty for 024 412 3456", accounts });
    expect(JSON.stringify(f.calls[0]!.body.messages)).not.toContain("412");
    expect(out).toMatchObject({ ok: true, proposal: { requests: [{ recipient: { phone_number: "024 412 3456" } }] } });
  });

  it("when Groq can't answer, or answers something unusable, the keyword rules answer", async () => {
    const reasons: string[] = [];
    const busy = createGroqInterpreter({ apiKey: "k", secondModel: null, fetch: fakeFetch(new Response("{}", { status: 429 })).fn, onFallback: (r) => reasons.push(r) });
    expect(await busy.interpret({ text: "send money to Ama", accounts })).toMatchObject({ ok: true, proposal: { requests: [{ intent: "money_transfer", amount_cedis: null }] } });
    const odd = createGroqInterpreter({ apiKey: "k", fetch: fakeFetch(ok({ requests: [{ intent: "launch_rocket" }] })).fn, onFallback: (r) => reasons.push(r) });
    expect(await odd.interpret({ text: "send money to Ama", accounts })).toMatchObject({ ok: true, proposal: { requests: [{ intent: "money_transfer" }] } });
    expect(reasons).toEqual(["busy", "answer_failed_checks"]);
  });

  it("is on only when GROQ_API_KEY is set", () => {
    expect(groqInterpreterFromEnv({})).toBeUndefined();
    expect(groqInterpreterFromEnv({ GROQ_API_KEY: "  " })).toBeUndefined();
    expect(groqInterpreterFromEnv({ GROQ_API_KEY: "gsk_x" })?.kind).toBe("ai");
  });
});

import { noMoneyIn } from "../src/server/groq-interpreter.js";
describe("plain conversation skips the payment check (one AI call, not two)", () => {
  it("knows chat from money talk", () => {
    for (const t of ["hello", "What is the capital of Ghana?", "how are you today", "tell me a joke"]) expect(noMoneyIn(t)).toBe(true);
    for (const t of ["send my sister something", "I want to dash Kofi", "buy credit", "fa sika ma Ama", "pay ECG", "my balance", "20"]) expect(noMoneyIn(t)).toBe(false);
  });
});
