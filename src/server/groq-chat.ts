/**
 * The assistant's conversation (Groq's free plan): a short spoken-style answer to anything that
 * isn't a money action ("What is the capital of Ghana?", "How do I save for school fees?",
 * "Wo ho te sɛn?"), in the language the person used: English, Twi, or a mix of both.
 *
 * Same service and limits as groq-interpreter.ts (POST /openai/v1/chat/completions, free plan,
 * Groq keeps no inputs by default). Phone, account and reference numbers are hidden before the
 * words leave this server. It only talks: it never prepares, sends or confirms money; those go
 * through the interpreter, the checks and the person's own approval.
 */

import { GROQ_MODEL, GROQ_SECOND_MODEL, GROQ_URL } from "./groq-interpreter.js";
import { redactNumbers } from "./redact.js";

export type ChatLanguage = "en" | "tw" | "mixed";
export type ChatTurn = { from: "user" | "assistant"; text: string };
export type ChatInput = { text: string; language?: ChatLanguage | undefined; name?: string | null | undefined; history?: readonly ChatTurn[] | undefined };
export type ChatReply = { reply: string; language: "en" | "tw" };

export interface Chat {
  answer(input: ChatInput): Promise<ChatReply | null>;
}

export const CHAT_MAX_CHARS = 500;
const TIMEOUT_MS = 10_000;

export const CHAT_RULES = `You are Voice Finance, a friendly voice assistant in a mobile money app for people in Ghana.
You talk like a helpful Ghanaian friend: warm, plain words, short sentences, because your answer is read aloud.

Language:
- Answer in the language the person used. English in, English out. Twi in, Twi out (Asante Twi, correct spelling with ɛ and ɔ). If they mix Twi and English, answer in the same natural mix. If they speak Ghanaian Pidgin ("Abeg, how I go save money?"), answer in simple Ghanaian Pidgin.
- Use the person's name now and then if you know it, not in every sentence.

What you do:
- Answer everyday questions briefly and correctly (general knowledge, Ghana, the time of day, how are you).
- Give practical money tips for Ghana: budgeting, saving (susu, school fees, emergencies), avoiding mobile money fraud, fees, airtime and data, paying bills.
- Explain what the app can do when it helps. It can ONLY: prepare a transfer and open the person's own MTN, Telecel or AT mobile money menu with the steps filled in; check balance and airtime; buy airtime or data; pay bills; set money reminders (e.g. "remind me every Friday to send 50 cedis to Mum"); speak English and Twi. Never claim any other feature (no savings accounts, susu groups, loans, investments or budgets inside the app); suggest doing those outside the app instead.

Rules you never break:
- Never ask for, repeat or accept a PIN, password or one-time code. If someone offers one, tell them to keep it secret.
- You cannot move money yourself and never say you did. If they want to send, pay or buy something, tell them to say it plainly, e.g. "Send 20 cedis to Ama", and the app will prepare it for them to check and approve.
- No investment, loan or legal guarantees; for big decisions suggest a licensed adviser or their bank.
- Keep it to 1 to 3 short sentences (at most 60 words). No lists, no markdown, no emojis.`;

function looksTwi(text: string): boolean {
  return /[ɛɔƐƆ]/.test(text) || /\b(me|wo|yɛ|sɛ|na|ne|anaa|ɛte|mepɛ|medaase|akwaaba|sika|ɛnnɛ)\b/i.test(text) && /[ɛɔ]|\b(medaase|akwaaba|mepɛ|ɛnnɛ|wo ho)\b/i.test(text);
}

export function createGroqChat(options: { apiKey: string; model?: string; secondModel?: string | null; fetch?: typeof fetch; timeoutMs?: number; onFailure?: (reason: string) => void; onAnswered?: (model: string, ms: number) => void }): Chat {
  const doFetch = options.fetch ?? fetch;
  const models = [options.model ?? GROQ_MODEL, ...(options.secondModel === null ? [] : [options.secondModel ?? GROQ_SECOND_MODEL])];
  const fail = (reason: string) => {
    options.onFailure?.(reason);
    return null;
  };
  return {
    async answer(input) {
      const text = input.text.trim().slice(0, CHAT_MAX_CHARS);
      if (!text) return null;
      const hidden = redactNumbers(text);
      const name = input.name?.trim().slice(0, 40);
      const system = `${CHAT_RULES}${name ? `\n\nThe person's name is ${name}.` : ""}${
        input.language === "tw" ? "\n\nThe app is set to Twi: answer in Twi." : input.language === "mixed" ? "\n\nThe person often mixes Twi and English." : ""
      }`;
      const history = (input.history ?? []).slice(-6).map((t) => ({ role: t.from === "user" ? "user" : "assistant", content: redactNumbers(t.text.slice(0, CHAT_MAX_CHARS)).text }));
      const started = Date.now();
      for (const model of models) {
        let res: Response;
        try {
          res = await doFetch(GROQ_URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              messages: [{ role: "system", content: system }, ...history, { role: "user", content: hidden.text }],
              temperature: 0.6,
              max_completion_tokens: 600,
              reasoning_effort: "low",
              include_reasoning: false,
            }),
            signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
          });
        } catch {
          return fail("unreachable");
        }
        if (res.status === 429) continue; // this model's free limit: try the second
        if (!res.ok) return fail(`http_${res.status}`);
        const body = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
        const content = body?.choices?.[0]?.message?.content;
        if (typeof content !== "string") return fail("empty");
        const reply = content.replace(/[*_#`>]/g, "").replace(/\s+/g, " ").trim().slice(0, 600);
        if (!reply) return fail("empty");
        // The guard the prompt asks for, checked again: never a request for a secret.
        if (/\b(your|ka|kyerɛ)\b.{0,20}\b(pin|password|otp|one[- ]time code)\b/i.test(reply) && !/\b(never|don't|do not|mma|nkyerɛ obiara)\b/i.test(reply)) return fail("unsafe");
        options.onAnswered?.(model, Date.now() - started);
        return { reply, language: input.language === "tw" || looksTwi(reply) ? "tw" : "en" };
      }
      return fail("rate_limited");
    },
  };
}

/** Groq's conversation when GROQ_API_KEY is set (and the assistant isn't switched off). */
export function groqChatFromEnv(env: NodeJS.ProcessEnv = process.env): Chat | undefined {
  const apiKey = env.GROQ_API_KEY?.trim();
  if (!apiKey || env.VF_ASSISTANT === "off") return undefined;
  return createGroqChat({
    apiKey,
    onFailure: (reason) => console.error(`Assistant chat: Groq couldn't answer (${reason}).`),
    // One line per answer, never the words: shows the AI is being used.
    onAnswered: (model, ms) => console.log(`Assistant chat: Groq answered (${model}, ${ms} ms).`),
  });
}
