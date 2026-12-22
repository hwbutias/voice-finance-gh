/**
 * Typed requests to the assistant (step 9b).
 *
 * The server's AI service turns the words into a draft. The draft is then
 * treated like any other AI output in the session: rebuilt into the raw shape
 * and checked again by validateIntent before anything happens, and the user
 * still confirms on the normal card.
 *
 * Only the dev API server has the AI service. In the in-browser demo there is
 * no assistant, and the typing box says so instead of pretending.
 */

import { ApiClient } from "../api/client";

/** Server error codes the UI explains (anything else is shown as "unavailable"). */
export type AssistantErrorCode =
  | "assistant_unavailable"
  | "assistant_busy"
  | "assistant_declined"
  | "assistant_unclear"
  | "too_many_requests"
  | "assistant_too_many";

const KNOWN: readonly AssistantErrorCode[] = ["assistant_unavailable", "assistant_busy", "assistant_declined", "assistant_unclear", "too_many_requests", "assistant_too_many"];

/** drafts: one per request in the message (PRD §10.4); draft is the first. */
export type TextAnswer = { ok: true; draft: unknown; drafts?: unknown[] } | { ok: false; error: AssistantErrorCode };

/** "ai": a real AI service; "demo_rules": the free keyword stand-in (no AI); null: off or unreachable. */
export type AssistantKind = "ai" | "demo_rules" | null;

export type ChatTurn = { from: "user" | "assistant"; text: string };
export type ChatAnswer = { reply: string; language: "en" | "tw" };

export interface TextAssistant {
  interpret(text: string): Promise<TextAnswer>;
  kind(): Promise<AssistantKind>;
  /** A conversational answer (the AI's own words) for anything that isn't a money action; null when it can't. */
  chat?(text: string, history: readonly ChatTurn[], language?: "en" | "tw" | "mixed", name?: string | null): Promise<ChatAnswer | null>;
}

export class ApiTextAssistant implements TextAssistant {
  constructor(private readonly client: ApiClient = new ApiClient()) {}

  async kind(): Promise<AssistantKind> {
    try {
      const answer = await this.client.call<{ kind: AssistantKind }>("GET", "/assistant/status");
      return answer.ok && (answer.body.kind === "ai" || answer.body.kind === "demo_rules") ? answer.body.kind : null;
    } catch {
      return null;
    }
  }

  async chat(text: string, history: readonly ChatTurn[], language?: "en" | "tw" | "mixed", name?: string | null): Promise<ChatAnswer | null> {
    try {
      const answer = await this.client.call<{ reply?: unknown; language?: unknown }>("POST", "/assistant/chat", {
        text,
        history: history.slice(-6).map((t) => ({ from: t.from, text: t.text.slice(0, 1000) })),
        ...(language ? { language } : {}),
        ...(name?.trim() ? { name: name.trim().slice(0, 40) } : {}),
      });
      if (!answer.ok || typeof answer.body.reply !== "string" || !answer.body.reply.trim()) return null;
      return { reply: answer.body.reply.trim(), language: answer.body.language === "tw" ? "tw" : "en" };
    } catch {
      return null;
    }
  }

  async interpret(text: string): Promise<TextAnswer> {
    try {
      const answer = await this.client.call<{ draft: unknown; drafts?: unknown[] }>("POST", "/assistant/interpret", { text });
      if (answer.ok) return { ok: true, draft: answer.body.draft, ...(Array.isArray(answer.body.drafts) ? { drafts: answer.body.drafts } : {}) };
      return { ok: false, error: KNOWN.includes(answer.error as AssistantErrorCode) ? (answer.error as AssistantErrorCode) : "assistant_unavailable" };
    } catch {
      return { ok: false, error: "assistant_unavailable" };
    }
  }
}

/**
 * The server's draft back into the raw AI shape, so the session checks it with
 * the same validator as every other proposal. Fields we do not recognise are
 * dropped; the validator rejects anything else that is wrong.
 */
export function draftToRaw(draft: unknown): unknown {
  if (typeof draft !== "object" || draft === null) return draft;
  const d = draft as Record<string, unknown>;
  let recipient = d.recipient;
  if (typeof recipient === "object" && recipient !== null && (recipient as Record<string, unknown>).type === "phone_number") {
    recipient = { type: "phone_number", phone_number: (recipient as Record<string, unknown>).e164 };
  }
  return {
    intent: d.intent,
    language: d.language,
    currency: d.currency,
    amount_minor: d.amount_minor,
    source_account_id: d.source_account_id,
    source_preference: d.source_preference,
    recipient,
    reference: d.reference,
    rule: d.rule,
    rule_action: d.rule_action,
    status: d.status,
  };
}
