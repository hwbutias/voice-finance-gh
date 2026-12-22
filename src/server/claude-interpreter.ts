/**
 * Claude as the assistant's AI service (one Interpreter implementation).
 *
 * - Structured outputs: the answer must match MODEL_OUTPUT_SCHEMA.
 * - Server-side refusal fallbacks are on ("default"): if the model declines
 *   for policy reasons, the API retries on a fallback model in the same call.
 * - The user's words are passed as data inside <user_request>; the model only
 *   classifies and extracts. It has no tools and cannot act.
 * - Credentials: new Anthropic() reads ANTHROPIC_API_KEY (or an
 *   `ant auth login` profile). Nothing is logged.
 */

import Anthropic from "@anthropic-ai/sdk";
import { withRedaction } from "./redact.js";
import { ASSISTANT_RULES as SYSTEM } from "./assistant-rules.js";
import { MODEL_OUTPUT_SCHEMA, type InterpretInput, type InterpretOutcome, type Interpreter } from "./assistant.js";

export const CLAUDE_MODEL = "claude-opus-5-5";


type MessagesClient = Pick<Anthropic, "beta">;

export function createClaudeInterpreter(client: MessagesClient = new Anthropic()): Interpreter {
  // PRD: sensitive numbers never leave this server (redact.ts).
  return withRedaction({
    kind: "ai",
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      const accountList = input.accounts.map((a) => `- id: ${a.id} | name: ${a.name} | kind: ${a.kind}`).join("\n") || "(none)";
      let response;
      try {
        response = await client.beta.messages.create({
          model: CLAUDE_MODEL,
          max_tokens: 4000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "low", format: { type: "json_schema", schema: MODEL_OUTPUT_SCHEMA as unknown as Record<string, unknown> } },
          system: `${SYSTEM}\n\nThe user's accounts:\n${accountList}`,
          messages: [{ role: "user", content: `<user_request>\n${input.text}\n</user_request>` }],
        });
      } catch (error) {
        if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) return { ok: false, reason: "busy" };
        return { ok: false, reason: "unavailable" };
      }
      if (response.stop_reason === "refusal") return { ok: false, reason: "refused" };
      if (response.stop_reason !== "end_turn") return { ok: false, reason: "incomplete" };
      const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      try {
        return { ok: true, proposal: JSON.parse(text) as unknown };
      } catch {
        return { ok: false, reason: "incomplete" };
      }
    },
  });
}

/** Use Claude only when credentials are configured; otherwise the endpoint answers 503. */
export function claudeInterpreterFromEnv(env: NodeJS.ProcessEnv = process.env): Interpreter | undefined {
  return env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN ? createClaudeInterpreter() : undefined;
}
