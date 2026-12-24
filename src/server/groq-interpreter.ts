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
 * The keyword rules answer first; Groq is asked only when they aren't sure, which keeps the free
 * plan's small allowance (100 requests a day per model, 8,000 tokens a minute on this key) for the
 * sentences that need it. When Groq can't answer (offline, busy, limit used up, an answer that
 * fails the checks), the rules' answer is used, so the chat never goes quiet.
 */

import { ASSISTANT_RULES } from "./assistant-rules.js";
import { MODEL_OUTPUT_SCHEMA, checkRequests, type InterpretInput, type InterpretOutcome, type Interpreter } from "./assistant.js";
import { createDemoInterpreter } from "./demo-interpreter.js";
import { withRedaction } from "./redact.js";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_MODEL = "openai/gpt-oss-120b";
/** Free-plan limits are per model, so when the first is over its limit the second is asked. */
export const GROQ_SECOND_MODEL = "openai/gpt-oss-20b";
const TIMEOUT_MS = 8000;

type Fetch = typeof fetch;

/**
 * The answer schema as Groq's strict checker accepts it. Groq rejected null for
 * `anyOf: [{type: "null"}, {type: "string", enum}]` (json_validate_failed), so those become
 * `{type: ["string", "null"], enum: [..., null]}`. The meaning is unchanged, and the
 * server checks every answer again either way.
 */
export function groqSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(groqSchema);
  if (!node || typeof node !== "object") return node;
  const n = node as Record<string, unknown>;
  const any = n.anyOf;
  if (Array.isArray(any) && any.length === 2) {
    const nul = any.find((b) => (b as Record<string, unknown>).type === "null");
    const str = any.find((b) => (b as Record<string, unknown>).type === "string" && Array.isArray((b as Record<string, unknown>).enum)) as Record<string, unknown> | undefined;
    if (nul && str) {
      const { anyOf: _drop, ...rest } = n;
      return { ...rest, type: ["string", "null"], enum: [...(str.enum as unknown[]), null] };
    }
  }
  return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, groqSchema(v)]));
}
const GROQ_SCHEMA = groqSchema(MODEL_OUTPUT_SCHEMA);

interface GroqOptions {
  apiKey: string;
  model?: string;
  /** Asked when the first model is over its free limit; null for none. */
  secondModel?: string | null;
  fetch?: Fetch;
  timeoutMs?: number;
  /** Told when Groq couldn't answer and the rules did (for the server log; never the words). */
  onFallback?: (reason: string) => void;
  /** Told after each Groq answer that was used: which model and how long (never the words). */
  onAnswered?: (model: string, ms: number) => void;
}

/** Groq alone: an outcome for every call, never a throw. */
export function createGroqOnly(options: GroqOptions): Interpreter {
  const doFetch = options.fetch ?? fetch;
  const call = async (input: InterpretInput, strict: boolean, model: string): Promise<{ status: number; text: string | null }> => {
    const accountList = input.accounts.map((a) => `- id: ${a.id} | name: ${a.name} | kind: ${a.kind}`).join("\n") || "(none)";
    const system = `${ASSISTANT_RULES}\n\nThe user's accounts:\n${accountList}${
      strict ? "" : `\n\nAnswer with one JSON object only, matching this JSON Schema:\n${JSON.stringify(GROQ_SCHEMA)}`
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
          ? { type: "json_schema", json_schema: { name: "voice_finance_requests", schema: GROQ_SCHEMA, strict: true } }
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
        const first = options.model ?? GROQ_MODEL;
        const second = options.secondModel === undefined ? GROQ_SECOND_MODEL : options.secondModel;
        let model = first;
        const started = Date.now();
        let answer = await call(input, true, model);
        if (answer.status === 429 && second && second !== first) {
          model = second;
          answer = await call(input, true, model);
        }
        // The model's answer didn't fit the strict schema: once more in JSON mode, the schema in the prompt.
        if (answer.status === 400) answer = await call(input, false, model);
        if (answer.status === 429 || answer.status >= 500) return { ok: false, reason: "busy" };
        if (answer.status !== 200) return { ok: false, reason: "unavailable" };
        if (answer.text === null) return { ok: false, reason: "incomplete" };
        const proposal = JSON.parse(answer.text) as unknown;
        options.onAnswered?.(model, Date.now() - started);
        return { ok: true, proposal };
      } catch (error) {
        return { ok: false, reason: error instanceof SyntaxError ? "incomplete" : "unavailable" };
      }
    },
  };
}

/**
 * A rules answer good enough to use without asking Groq: it passes the checks, it isn't
 * "didn't understand", and every payment in it has its amount (and a send, its recipient).
 * Saves the free plan's small daily allowance for the sentences the rules can't read.
 */
export function rulesAreSure(proposal: unknown, accountIds: readonly string[]): boolean {
  const check = checkRequests(proposal, accountIds);
  if (!check.ok) return false;
  return check.intents.every((i) => {
    if (i.intent === "help_request") return false;
    if (i.intent === "money_transfer") return i.amountMinor !== null && i.recipient !== null;
    if (i.intent === "airtime_purchase" || i.intent === "data_purchase" || i.intent === "bill_payment") return i.amountMinor !== null;
    return true;
  });
}

/** No number and no word about money, paying or the app's services, in English, Twi or Pidgin. */
export function noMoneyIn(text: string): boolean {
  if (/\d/.test(text)) return false;
  return !/\b(?:send|sent|pay|paid|buy|bought|top\s*up|airtime|credit|data|bundle|bill|ecg|water|dstv|gotv|balance|momo|mobile\s+money|cash|cedi|cedis|ghs|money|transfer|withdraw|deposit|loan|owe|debt|dash|give|save|saving|goal|remind|limit|spend|spent|budget|bank|account|wallet|fee|refund|scam|fraud|pin|send\s+back|sika|soma|tua|tɔ|fa\s+ma|kora|ka|bosea|chop\s+money|mama|papa|sister|brother|mum|dad)\b/i.test(text);
}

/**
 * The keyword rules first; Groq (numbers hidden) only when the rules aren't sure; and the
 * rules' answer again whenever Groq can't answer or answers something that fails the checks.
 */
export function createGroqInterpreter(options: GroqOptions): Interpreter {
  const groq = withRedaction(createGroqOnly(options));
  const rules = createDemoInterpreter();
  return {
    kind: "ai",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      const ids = input.accounts.map((a) => a.id);
      const fromRules = await rules.interpret(input);
      if (fromRules.ok && rulesAreSure(fromRules.proposal, ids)) return fromRules;
      // Plain conversation ("hello", "what's the capital of Ghana?"): no figure and no money word,
      // so it isn't a payment. The rules' answer (help) goes to the chat model, one AI call, not two.
      if (fromRules.ok && noMoneyIn(input.text)) return fromRules;
      const outcome = await groq.interpret(input);
      // An answer that wouldn't pass the server's checks is no better than none.
      const check = outcome.ok ? checkRequests(outcome.proposal, ids) : null;
      if (outcome.ok && check && (check.ok || check.reason === "too_many")) return outcome;
      options.onFallback?.(outcome.ok ? "answer_failed_checks" : outcome.reason);
      return fromRules;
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
    onAnswered: (model, ms) => console.log(`Groq answered (${model}, ${ms} ms).`),
  });
}
