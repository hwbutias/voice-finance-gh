import { describe, expect, it } from "vitest";
import { audioType } from "../src/speech/khaya.js";
import { createGroqChat } from "../src/server/groq-chat.js";

type Call = { url: string; body: Record<string, unknown> };

function fakeGroq(answers: Array<{ status: number; content?: string }>) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const a = answers.shift() ?? { status: 500 };
    return new Response(JSON.stringify({ choices: [{ message: { content: a.content ?? "" } }] }), { status: a.status });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

describe("Groq conversation", () => {
  it("answers a general question in the AI's own words", async () => {
    const g = fakeGroq([{ status: 200, content: "Accra is the capital of Ghana." }]);
    const chat = createGroqChat({ apiKey: "k", fetch: g.fetch });
    expect(await chat.answer({ text: "What is the capital of Ghana?" })).toEqual({ reply: "Accra is the capital of Ghana.", language: "en" });
    const messages = g.calls[0]!.body.messages as Array<{ role: string; content: string }>;
    expect(messages[0]!.role).toBe("system");
    expect(messages[0]!.content).toMatch(/never ask for, repeat or accept a PIN/i);
    expect(messages.at(-1)).toEqual({ role: "user", content: "What is the capital of Ghana?" });
  });

  it("answers Twi with Twi and marks it so the Twi voice reads it", async () => {
    const g = fakeGroq([{ status: 200, content: "Me ho yɛ, meda wo ase. Ɛdeɛn na metumi ayɛ ama wo?" }]);
    const chat = createGroqChat({ apiKey: "k", fetch: g.fetch });
    expect((await chat.answer({ text: "Wo ho te sɛn?", name: "Kofi" }))?.language).toBe("tw");
    expect((g.calls[0]!.body.messages as Array<{ content: string }>)[0]!.content).toMatch(/name is Kofi/);
  });

  it("hides phone numbers before the words leave the server", async () => {
    const g = fakeGroq([{ status: 200, content: "Okay." }]);
    await createGroqChat({ apiKey: "k", fetch: g.fetch }).answer({ text: "Is 0241234567 a good number to save?" });
    expect(JSON.stringify(g.calls[0]!.body)).not.toContain("0241234567");
  });

  it("tries the second model over the free limit, and gives null when neither answers", async () => {
    const g = fakeGroq([{ status: 429 }, { status: 200, content: "Hi!" }]);
    expect((await createGroqChat({ apiKey: "k", fetch: g.fetch }).answer({ text: "hi there" }))?.reply).toBe("Hi!");
    expect(g.calls.map((c) => c.body.model)).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
    const down = fakeGroq([{ status: 429 }, { status: 429 }]);
    expect(await createGroqChat({ apiKey: "k", fetch: down.fetch }).answer({ text: "hi" })).toBeNull();
  });

  it("refuses an answer that asks for a PIN", async () => {
    const g = fakeGroq([{ status: 200, content: "Please tell me your PIN so I can help." }]);
    expect(await createGroqChat({ apiKey: "k", fetch: g.fetch }).answer({ text: "help" })).toBeNull();
  });
});

describe("Khaya audio type", () => {
  it("names MP3 the way browsers and Android's WebView accept", () => {
    expect(audioType("audio/mp3")).toBe("audio/mpeg");
    expect(audioType(null)).toBe("audio/mpeg");
    expect(audioType("audio/wav; charset=x")).toBe("audio/wav");
    expect(audioType("audio/ogg")).toBe("audio/ogg");
  });
});
