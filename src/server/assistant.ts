/**
 * Text assistant endpoint (step 9):
 *
 *   GET  /assistant/status      is an assistant on, and is it real AI or the demo rules
 *   POST /assistant/interpret   { text }  →  a draft for each thing the user asked for
 *   POST /assistant/chat        { text, language?, history? }  →  { reply, language }: a spoken-style
 *                               answer to anything that isn't a money action (Groq; never moves money)
 *
 * One message can hold up to MAX_REQUESTS requests ("Send Ama 100 cedis, buy
 * me 20 cedis airtime and pay my internet bill", PRD §10.4). Each becomes its
 * own draft, checked on its own, and later its own payment with its own
 * approval on the provider's prompt. Nothing is ever approved as a batch.
 *
 * The AI service only reads the words and proposes a draft. It never sees or
 * creates a payment, never confirms, approves or switches anything on.
 * Everything after the draft is decided by our own rules (validateIntent) and
 * by the user tapping through the normal confirmation screens.
 *
 * The AI service is behind the Interpreter interface so it can be swapped
 * (the PRD has not fixed a provider). Claude is the first implementation
 * (claude-interpreter.ts); a free keyword stand-in is demo-interpreter.ts.
 * With no interpreter configured, the endpoint
 * answers 503 assistant_unavailable and the app falls back to buttons.
 */

import { z } from "zod";
import { INTENTS, RULE_ACTIONS, validateIntent, type IntentName, type ValidatedIntent } from "../intent.js";
import { parseCedis } from "../money.js";
import { AccountRepository, type Database } from "../db/index.js";
import { badRequest, json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";
import type { Chat } from "./groq-chat.js";

/** What the AI service is told about the user's own accounts (no balances, no numbers). */
export type AccountHint = { id: string; name: string; kind: string };

export type InterpretInput = { text: string; accounts: readonly AccountHint[] };

/**
 * The service's proposal, in the model-facing shape (MODEL_OUTPUT_SCHEMA).
 * Kept as unknown: it is checked here, never trusted.
 */
export type InterpretOutcome =
  | { ok: true; proposal: unknown }
  | { ok: false; reason: "refused" | "incomplete" | "busy" | "unavailable" };

export interface Interpreter {
  /** "ai": a real AI service. "demo_rules": the free keyword stand-in (demo-interpreter.ts). */
  readonly kind: "ai" | "demo_rules";
  interpret(input: InterpretInput): Promise<InterpretOutcome>;
}

export const MAX_TEXT_LENGTH = 500;
/** Requests understood from one message; more is refused (ask for fewer at a time). */
export const MAX_REQUESTS = 3;

const nullableString = { type: ["string", "null"] } as const;

/**
 * JSON Schema the AI service must answer in (structured outputs).
 * Every field is required; "not said" is null. The amount is a decimal
 * string in cedis ("12.50"), converted to pesewas by us, so the model never
 * does the ×100 arithmetic. There is no status, confirmation or approval
 * field: the AI has no way to say "do it".
 */
export const PROPOSAL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "language", "amount_cedis", "source_account_id", "source_preference", "recipient", "reference", "rule", "rule_action"],
  properties: {
    intent: { type: "string", enum: [...INTENTS] },
    language: { type: "string", enum: ["en", "tw", "mixed"] },
    amount_cedis: { ...nullableString, description: 'Amount in Ghana cedis as digits, e.g. "50" or "12.50"; null if not said.' },
    source_account_id: { ...nullableString, description: "ID of the user's account to pay from, only if clearly named; else null." },
    source_preference: {
      anyOf: [{ type: "null" }, { type: "string", enum: ["cheapest"] }],
      description: '"cheapest" if the user asked to pay from whichever account charges the lowest fee; else null.',
    },
    recipient: {
      anyOf: [
        { type: "null" },
        obj({ type: { const: "phone_number" }, phone_number: { type: "string" } }),
        obj({ type: { const: "contact_name" }, name: { type: "string" } }),
        obj({ type: { const: "bank_account" }, bank_code: nullableString, account_number: nullableString }),
        obj({ type: { const: "merchant" }, merchant_id: { type: "string" } }),
        obj({ type: { const: "biller" }, biller_name: { type: "string" }, customer_reference: nullableString }),
        obj({ type: { const: "own_account" }, account_id: { type: "string" } }),
        obj({ type: { const: "self" } }),
      ],
    },
    reference: { ...nullableString, description: "Payment note the user asked for; else null." },
    rule: {
      description:
        "create_automation: the balance rule described (keep at most an amount in one account, move the rest to another). modify_automation: only the parts the user wants changed, with source_account_id the account whose rule it is. Else null.",
      anyOf: [
        { type: "null" },
        obj({
          source_account_id: { ...nullableString, description: "Account the money is moved out of; null if not clear." },
          destination_account_id: { ...nullableString, description: "Account the extra goes to; null if not clear." },
          keep_cedis: { ...nullableString, description: 'Most to keep in the source account, in cedis as digits ("1000"); null if not said.' },
          daily_limit_cedis: { ...nullableString, description: "Most to move per day, in cedis as digits; null if not said." },
        }),
      ],
    },
    rule_action: {
      anyOf: [{ type: "null" }, { type: "string", enum: [...RULE_ACTIONS] }],
      description:
        'Only for pause_automation: "pause" a rule, "resume" (turn a paused rule back on) or "stop_all" (pause every rule). Name the account in source_account_id if they said one. Else null.',
    },
  },
} as const;

/** The whole answer: one proposal per request, in the order the user said them. */
export const MODEL_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["requests"],
  properties: {
    requests: {
      type: "array",
      minItems: 1,
      items: PROPOSAL_SCHEMA,
      description: `One entry per separate thing the user asked for, in order (at most ${MAX_REQUESTS}). Usually one.`,
    },
  },
} as const;

function obj(properties: Record<string, unknown>) {
  return { type: "object", additionalProperties: false, required: Object.keys(properties), properties };
}

/** Model-facing shape, checked again here (the schema constrains the model; this protects us). */
const ModelProposal = z.strictObject({
  intent: z.enum(INTENTS),
  language: z.enum(["en", "tw", "mixed"]),
  amount_cedis: z.string().max(20).nullable(),
  source_account_id: z.string().max(64).nullable(),
  /** Optional so that answers from before routing existed still check. */
  source_preference: z.enum(["cheapest"]).nullable().optional(),
  recipient: z.record(z.string(), z.unknown()).nullable(),
  reference: z.string().max(140).nullable(),
  /** Optional so that answers from before rules existed still check. */
  rule: z
    .strictObject({
      source_account_id: z.string().max(64).nullable(),
      destination_account_id: z.string().max(64).nullable(),
      keep_cedis: z.string().max(20).nullable(),
      daily_limit_cedis: z.string().max(20).nullable(),
    })
    .nullable()
    .optional(),
  /** Optional so that answers from before rule actions existed still check. */
  rule_action: z.enum(RULE_ACTIONS).nullable().optional(),
});

/** "1000" → pesewas; null stays null. `zeroOk`: keeping nothing is a valid rule. */
function cedisField(name: string, value: string | null, zeroOk: boolean): { ok: true; value: number | null } | { ok: false; detail: string } {
  if (value === null) return { ok: true, value: null };
  const amount = parseCedis(value);
  if (!amount.ok) return { ok: false, detail: `${name}: ${amount.error}` };
  if (amount.pesewas < 0 || (!zeroOk && amount.pesewas === 0)) return { ok: false, detail: `${name}: must be more than zero` };
  return { ok: true, value: amount.pesewas };
}

const Body = z.strictObject({ text: z.string().trim().min(1).max(MAX_TEXT_LENGTH) });
const ChatBody = z.strictObject({
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  language: z.enum(["en", "tw", "mixed"]).optional(),
  /** The name the person asked to be called (set on the phone at sign-up). */
  name: z.string().trim().max(40).optional(),
  history: z.array(z.strictObject({ from: z.enum(["user", "assistant"]), text: z.string().max(1000) })).max(10).optional(),
});

export type AssistantDeps = {
  db: Database;
  authenticate: Authenticate;
  /** Absent when no AI service is configured. */
  interpreter?: Interpreter | undefined;
  /** The assistant's conversation (Groq); absent means /assistant/chat answers 503. */
  chat?: Chat | undefined;
  /** Requests per user per minute (protects cost and the service). Default 20. */
  perMinute?: number;
  now?: () => Date;
};

export type ProposalCheck = { ok: true; intent: ValidatedIntent } | { ok: false; detail: string[] };

/** Turn the model-facing proposal into our intent shape and run our rules on it. */
export function checkProposal(proposal: unknown, accountIds: readonly string[]): ProposalCheck {
  const parsed = ModelProposal.safeParse(proposal);
  if (!parsed.success) return { ok: false, detail: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const p = parsed.data;
  let amountMinor: number | null = null;
  if (p.amount_cedis !== null) {
    const amount = parseCedis(p.amount_cedis);
    if (!amount.ok || amount.pesewas <= 0) return { ok: false, detail: [`amount_cedis: ${amount.ok ? "must be more than zero" : amount.error}`] };
    amountMinor = amount.pesewas;
  }
  let rule: Record<string, unknown> | null = null;
  if (p.rule) {
    const keep = cedisField("rule.keep_cedis", p.rule.keep_cedis, true);
    if (!keep.ok) return { ok: false, detail: [keep.detail] };
    const limit = cedisField("rule.daily_limit_cedis", p.rule.daily_limit_cedis, false);
    if (!limit.ok) return { ok: false, detail: [limit.detail] };
    rule = dropNulls({
      kind: "balance_cap",
      source_account_id: p.rule.source_account_id,
      destination_account_id: p.rule.destination_account_id,
      keep_minor: keep.value,
      daily_limit_minor: limit.value,
    });
  }
  const result = validateIntent(
    {
      intent: p.intent,
      language: p.language,
      currency: "GHS",
      amount_minor: amountMinor,
      source_account_id: p.source_account_id,
      source_preference: p.source_preference ?? null,
      recipient: p.recipient === null ? null : dropNulls(p.recipient),
      reference: p.reference,
      rule,
      rule_action: p.rule_action ?? null,
      status: "draft",
    },
    { accountIds },
  );
  return result.ok ? { ok: true, intent: result.intent } : { ok: false, detail: result.errors.map((e) => `${e.path}: ${e.message}`) };
}

/** Optional recipient parts come back as null; our schema accepts null there, but keep the object tidy. */
export type RequestsCheck = { ok: true; intents: ValidatedIntent[] } | { ok: false; reason: "too_many" | "unclear"; detail: string[] };

/**
 * Every request in the answer, each checked on its own. A bare proposal (one
 * request, no "requests" list) is accepted too. If any request fails the
 * checks, none is used: the user is asked to say it another way.
 */
export function checkRequests(answer: unknown, accountIds: readonly string[]): RequestsCheck {
  const list =
    typeof answer === "object" && answer !== null && "requests" in answer ? (answer as { requests: unknown }).requests : [answer];
  if (!Array.isArray(list) || list.length === 0) return { ok: false, reason: "unclear", detail: ["requests: must be a non-empty list"] };
  if (list.length > MAX_REQUESTS) return { ok: false, reason: "too_many", detail: [`requests: at most ${MAX_REQUESTS}`] };
  const intents: ValidatedIntent[] = [];
  for (const [i, proposal] of list.entries()) {
    const checked = checkProposal(proposal, accountIds);
    if (!checked.ok) return { ok: false, reason: "unclear", detail: checked.detail.map((d) => `requests.${i}.${d}`) };
    intents.push(checked.intent);
  }
  return { ok: true, intents };
}

function dropNulls(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, v]) => v !== null));
}

export function draftBody(intent: ValidatedIntent) {
  return {
    intent: intent.intent as IntentName,
    language: intent.language,
    currency: intent.currency,
    amount_minor: intent.amountMinor,
    source_account_id: intent.sourceAccountId,
    source_preference: intent.sourcePreference,
    recipient: intent.recipient,
    reference: intent.reference,
    rule: intent.rule && {
      kind: intent.rule.kind,
      source_account_id: intent.rule.sourceAccountId,
      destination_account_id: intent.rule.destinationAccountId,
      keep_minor: intent.rule.keepMinor,
      daily_limit_minor: intent.rule.dailyLimitMinor,
    },
    rule_action: intent.ruleAction,
    missing_fields: intent.missingFields,
    requires_recipient_verification: intent.requiresRecipientVerification,
    requires_confirmation: intent.requiresConfirmation,
    requires_authentication: intent.requiresAuthentication,
    status: intent.status,
  };
}

const UNCLEAR = "I couldn't understand that safely. Please say it another way, or use the buttons.";

export function createAssistantApi(deps: AssistantDeps): Handler {
  const accounts = new AccountRepository(deps.db);
  const signed = signedIn(deps.authenticate);
  const now = deps.now ?? (() => new Date());
  const perMinute = deps.perMinute ?? 20;
  const recent = new Map<string, number[]>();
  /** ADMIN-001: count what the assistant made of a request (never the words). */
  const record = (userId: string, outcome: string, intents: Array<{ intent: string; language: string }> = []) => {
    const preferred = (deps.db.prepare("SELECT preferred_language FROM users WHERE id = ?").get(userId) as { preferred_language: string } | undefined)?.preferred_language;
    const language = intents[0]?.language === "tw" || (intents.length === 0 && preferred === "tw") ? "tw" : "en";
    deps.db
      .prepare("INSERT INTO assistant_events (user_id, language, interpreter, outcome, intents, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(userId, language, deps.interpreter?.kind ?? "none", outcome, JSON.stringify(intents.map((i) => i.intent)), now().toISOString());
  };

  const allow = (userId: string): boolean => {
    const t = now().getTime();
    const times = (recent.get(userId) ?? []).filter((x) => t - x < 60_000);
    if (times.length >= perMinute) {
      recent.set(userId, times);
      return false;
    }
    times.push(t);
    recent.set(userId, times);
    return true;
  };

  return new Router()
    .add(
      "GET",
      "/assistant/status",
      signed(async () => json(200, { available: deps.interpreter !== undefined, kind: deps.interpreter?.kind ?? null, chat: deps.chat !== undefined })),
    )
    .add(
      "POST",
      "/assistant/chat",
      signed(async (request, _params, userId) => {
        const body = ChatBody.safeParse(request.body);
        if (!body.success) return badRequest(body.error.issues);
        if (!deps.chat) return problem(503, "assistant_unavailable", "The assistant is not available right now.");
        if (!allow(userId)) return problem(429, "too_many_requests", "Please wait a moment before asking again.");
        const user = deps.db.prepare("SELECT display_name, preferred_language FROM users WHERE id = ?").get(userId) as { display_name: string; preferred_language: string } | undefined;
        // A real first name only: sign-up stores the phone number as a stand-in until a name is set.
        const stored = user?.display_name && !/\d/.test(user.display_name) ? user.display_name.split(/\s+/)[0] : null;
        const name = body.data.name && !/\d/.test(body.data.name) ? body.data.name : stored;
        let answer: Awaited<ReturnType<Chat["answer"]>> = null;
        try {
          answer = await deps.chat.answer({ text: body.data.text, language: body.data.language ?? (user?.preferred_language === "tw" ? "tw" : undefined), name, history: body.data.history });
        } catch {
          answer = null;
        }
        if (!answer) return problem(503, "assistant_busy", "The assistant is busy. Please try again in a moment.");
        record(userId, "understood", [{ intent: "chat", language: answer.language }]);
        return json(200, answer);
      }),
    )
    .add(
      "POST",
      "/assistant/interpret",
      signed(async (request, _params, userId) => {
        const body = Body.safeParse(request.body);
        if (!body.success) return badRequest(body.error.issues);
        if (!deps.interpreter) return problem(503, "assistant_unavailable", "The assistant is not available right now. Please use the buttons.");
        if (!allow(userId)) {
          record(userId, "rate_limited");
          return problem(429, "too_many_requests", "Please wait a moment before asking again.");
        }

        const owned = accounts.accountsOf(userId, now());
        const hints = owned.map((a) => ({ id: a.id, name: a.displayName, kind: a.kind }));
        let outcome: InterpretOutcome;
        try {
          outcome = await deps.interpreter.interpret({ text: body.data.text, accounts: hints });
        } catch {
          outcome = { ok: false, reason: "unavailable" };
        }
        if (!outcome.ok) {
          record(userId, { refused: "declined", incomplete: "unclear", busy: "busy", unavailable: "unavailable" }[outcome.reason]);
          switch (outcome.reason) {
            case "refused":
              return problem(422, "assistant_declined", "I can't help with that request. Please use the buttons.");
            case "incomplete":
              return problem(422, "assistant_unclear", UNCLEAR);
            case "busy":
              return problem(503, "assistant_busy", "The assistant is busy. Please try again in a moment.");
            case "unavailable":
              return problem(503, "assistant_unavailable", "The assistant is not available right now. Please use the buttons.");
          }
        }
        const checked = checkRequests(outcome.proposal, owned.map((a) => a.id));
        if (!checked.ok) {
          record(userId, checked.reason === "too_many" ? "too_many" : "unclear");
          return checked.reason === "too_many"
            ? problem(422, "assistant_too_many", `Please ask for up to ${MAX_REQUESTS} things at a time.`)
            : problem(422, "assistant_unclear", UNCLEAR);
        }
        const drafts = checked.intents.map(draftBody);
        record(userId, "understood", drafts);
        return json(200, {
          drafts,
          // The first one, for clients that handle one request at a time.
          draft: drafts[0],
          warnings: [...new Set(checked.intents.flatMap((i) => i.warnings))],
          understood_by: deps.interpreter.kind,
        });
      }),
    )
    .handler();
}
