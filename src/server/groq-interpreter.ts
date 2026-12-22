/**
 * Groq as the assistant's AI service, on Groq's free plan (no card, rate-limited).
 *
 * Built from Groq's documentation (console.groq.com/docs):
 * - POST https://api.groq.com/openai/v1/chat/completions, "Authorization: Bearer <key>".
 * - Structured outputs: response_format { type: "json_schema", json_schema: { name, schema, strict } }.
 *   If the model refuses the schema (HTTP 400), one retry in JSON object mode with the schema in the prompt.
 * - openai/gpt-oss-120b is a production reasoning model; reasoning_effort "low" keeps it quick,
 *   include_reasoning false leaves the reasoning out of the answer.
 * - Over the free limit Groq answers 429 (with retry-after); a spend block is a 400.
 * - Data: Groq does not keep inference inputs or outputs by default (temporary logs for abuse or
 *   errors, up to 30 days, unless Zero Data Retention is switched on in Data Controls), and its
 *   services agreement does not allow training on them.
 *
 * Whatever Groq answers is only a draft: the server checks it (checkRequests) and the app checks
 * it again, and the person still confirms and approves on their phone. Phone, account and
 * reference numbers are hidden before the words leave this server (withRedaction).
 *
 * When Groq can't answer (no network, busy, the day's free requests used up, an answer that
 * isn't valid JSON), the free keyword rules answer instead, so the chat never goes quiet.
 */

import { ASSISTANT_RULES } from "./assistant-rules.js";
import { MODEL_OUTPUT_SCHEMA, checkRequests, type InterpretInput, type InterpretOutcome, type Interpreter } from "./assistant.js";
import { createDemoInterpreter } from "./demo-interpreter.js";
import { withRedaction } from "./redact.js";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_MODEL = "openai/gpt-oss-120b";
const TIMEOUT_MS = 8000;

type Fetch = typeof fetch;

interface GroqOptions {
  apiKey: string;
  model?: string;
  fetch?: Fetch;
  timeoutMs?: number;
  /** Told when Groq couldn't answer and the rules did (for the server log; never the words). */
  onFallback?: (reason: string) => void;
}

/** Groq alone: an outcome for every call, never a throw. */
export function createGroqOnly(options: GroqOptions): Interpreter {
  const doFetch = options.fetch ?? fetch;
  const model = options.model ?? GROQ_MODEL;
  const call = async (input: InterpretInput, strict: boolean): Promise<{ status: number; text: string | null }> => {
    const accountList = input.accounts.map((a) => `- id: ${a.id} | name: ${a.name} | kind: ${a.kind}`).join("\n") || "(none)";
    const system = `${ASSISTANT_RULES}\n\nThe user's accounts:\n${accountList}${
      strict ? "" : `\n\nAnswer with one JSON object only, matching this JSON Schema:\n${JSON.stringify(MODEL_OUTPUT_SCHEMA)}`
    }`;
    const response = await doFetch(GROQ_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: 2000,
        reasoning_effort: "low",
        include_reasoning: false,
        response_format: strict
          ? { type: "json_schema", json_schema: { name: "voice_finance_requests", schema: MODEL_OUTPUT_SCHEMA, strict: true } }
          : { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: `<user_request>\n${input.text}\n</user_request>` },
        ],
      }),
    });
    if (!response.ok) return { status: response.status, text: null };
    const body = (await response.json()) as { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }> };
    const choice = body.choices?.[0];
    const content = choice?.message?.content;
    return { status: response.status, text: choice?.finish_reason === "stop" && typeof content === "string" ? content : null };
  };
  return {
    kind: "ai",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      try {
        let answer = await call(input, true);
        if (answer.status === 400) answer = await call(input, false);
        if (answer.status === 429 || answer.status >= 500) return { ok: false, reason: "busy" };
        if (answer.status !== 200) return { ok: false, reason: "unavailable" };
        if (answer.text === null) return { ok: false, reason: "incomplete" };
        return { ok: true, proposal: JSON.parse(answer.text) as unknown };
      } catch (error) {
        return { ok: false, reason: error instanceof SyntaxError ? "incomplete" : "unavailable" };
      }
    },
  };
}

/** Groq first, numbers hidden; the free keyword rules whenever Groq can't answer. */
export function createGroqInterpreter(options: GroqOptions): Interpreter {
  const groq = withRedaction(createGroqOnly(options));
  const rules = createDemoInterpreter();
  return {
    kind: "ai",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      const outcome = await groq.interpret(input);
      // An answer that wouldn't pass the server's checks is no better than none: the rules try instead.
      const check = outcome.ok ? checkRequests(outcome.proposal, input.accounts.map((a) => a.id)) : null;
      const usable = check !== null && (check.ok || check.reason === "too_many");
      if (outcome.ok && usable) return outcome;
      options.onFallback?.(outcome.ok ? "answer_failed_checks" : outcome.reason);
      return rules.interpret(input);
    },
  };
}

/** Only when GROQ_API_KEY is set; otherwise undefined (the caller uses the rules). */
export function groqInterpreterFromEnv(env: NodeJS.ProcessEnv = process.env): Interpreter | undefined {
  const apiKey = env.GROQ_API_KEY?.trim();
  if (!apiKey) return undefined;
  return createGroqInterpreter({
    apiKey,
    ...(env.GROQ_MODEL?.trim() ? { model: env.GROQ_MODEL.trim() } : {}),
    onFallback: (reason) => console.warn(`Groq couldn't answer (${reason}); the keyword rules answered.`),
  });
}
