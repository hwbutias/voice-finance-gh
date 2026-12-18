/**
 * Structured AI intents (PRD §31, §34).
 *
 * The AI never executes anything. It only proposes a structured intent, and this
 * module decides whether that proposal is acceptable. "AI interprets;
 * deterministic services validate and execute."
 *
 * Two layers:
 *  1. Shape: Zod checks the JSON has exactly the allowed fields and types.
 *     Unknown fields are rejected, and status must be "draft".
 *  2. Rules: we work out missing fields and the verification / confirmation /
 *     authentication requirements ourselves from fixed tables. The AI's own
 *     values for these are never trusted; disagreements are reported as warnings.
 *
 * Text fields (names, references) are treated as data, never as instructions.
 */

// zod/mini: the same checks as "zod", a fraction of the size in the app download.
import * as z from "zod/mini";
import { pesewas, type Pesewas } from "./money.js";
import { normalizeGhanaPhone } from "./phone.js";

// ---------------------------------------------------------------------------
// Intents
// ---------------------------------------------------------------------------

export const INTENTS = [
  "money_transfer",
  "own_account_transfer",
  "cash_in",
  "cash_out",
  "balance_enquiry",
  "transaction_search",
  "bill_payment",
  "airtime_purchase",
  "data_purchase",
  "merchant_payment",
  "payment_request",
  "create_automation",
  "pause_automation",
  "modify_automation",
  "financial_summary",
  "agent_float_enquiry",
  "agent_reconciliation",
  "fraud_report",
  "transaction_dispute",
  "cancel_action",
  "help_request",
] as const;

export type IntentName = (typeof INTENTS)[number];

export const RECIPIENT_TYPES = [
  "phone_number",
  "contact_name",
  "bank_account",
  "merchant",
  "biller",
  "own_account",
  "self",
] as const;

export type RecipientType = (typeof RECIPIENT_TYPES)[number];

type Field = "amount_minor" | "source_account_id" | "recipient";

type IntentRule = {
  required: readonly Field[];
  /** Recipient types allowed for this intent (empty = no recipient expected). */
  recipients: readonly RecipientType[];
  requiresConfirmation: boolean;
  requiresAuthentication: boolean;
};

const MONEY_OUT = { requiresConfirmation: true, requiresAuthentication: true } as const;
const CONFIRM_ONLY = { requiresConfirmation: true, requiresAuthentication: false } as const;
const READ_ONLY = { requiresConfirmation: false, requiresAuthentication: false } as const;

/**
 * Fixed rules per intent. Anything that moves money needs confirmation AND
 * provider authentication. Automation changes need confirmation because the AI
 * must never activate rules on its own (PRD §18.3); creating or modifying a
 * rule also needs a provider mandate, i.e. authentication.
 * Details of automation rules arrive in step 6.
 */
export const INTENT_RULES: Record<IntentName, IntentRule> = {
  money_transfer: {
    required: ["amount_minor", "source_account_id", "recipient"],
    recipients: ["phone_number", "contact_name", "bank_account"],
    ...MONEY_OUT,
  },
  own_account_transfer: {
    required: ["amount_minor", "source_account_id", "recipient"],
    recipients: ["own_account"],
    ...MONEY_OUT,
  },
  cash_in: {
    required: ["amount_minor", "recipient"],
    recipients: ["phone_number", "contact_name", "self"],
    ...MONEY_OUT,
  },
  cash_out: { required: ["amount_minor", "source_account_id"], recipients: [], ...MONEY_OUT },
  bill_payment: {
    // The amount can come from the biller's own bill lookup.
    required: ["source_account_id", "recipient"],
    recipients: ["biller"],
    ...MONEY_OUT,
  },
  airtime_purchase: {
    required: ["amount_minor", "source_account_id", "recipient"],
    recipients: ["phone_number", "contact_name", "self"],
    ...MONEY_OUT,
  },
  data_purchase: {
    required: ["amount_minor", "source_account_id", "recipient"],
    recipients: ["phone_number", "contact_name", "self"],
    ...MONEY_OUT,
  },
  merchant_payment: {
    required: ["amount_minor", "source_account_id", "recipient"],
    recipients: ["merchant"],
    ...MONEY_OUT,
  },
  payment_request: {
    required: ["amount_minor", "recipient"],
    recipients: ["phone_number", "contact_name"],
    ...CONFIRM_ONLY,
  },
  create_automation: { required: [], recipients: [], ...MONEY_OUT },
  modify_automation: { required: [], recipients: [], ...MONEY_OUT },
  pause_automation: { required: [], recipients: [], ...CONFIRM_ONLY },
  fraud_report: { required: [], recipients: [], ...CONFIRM_ONLY },
  transaction_dispute: { required: [], recipients: [], ...CONFIRM_ONLY },
  balance_enquiry: { required: [], recipients: [], ...READ_ONLY },
  transaction_search: { required: [], recipients: [], ...READ_ONLY },
  financial_summary: { required: [], recipients: [], ...READ_ONLY },
  agent_float_enquiry: { required: [], recipients: [], ...READ_ONLY },
  agent_reconciliation: { required: [], recipients: [], ...READ_ONLY },
  cancel_action: { required: [], recipients: [], ...READ_ONLY },
  help_request: { required: [], recipients: [], ...READ_ONLY },
};

/** Recipients that are other people or organisations must be verified by the provider. */
const THIRD_PARTY: readonly RecipientType[] = [
  "phone_number",
  "contact_name",
  "bank_account",
  "merchant",
  "biller",
];

// ---------------------------------------------------------------------------
// Layer 1: shape (what the AI is allowed to send)
// ---------------------------------------------------------------------------

const text = (max: number) => z.string().check(z.trim(), z.minLength(1), z.maxLength(max));
/** Not provided yet: either omitted or null. */
const maybe = <T extends z.ZodMiniType>(schema: T) => z.optional(z.nullable(schema));
const whole = "amount must be whole pesewas";

const RecipientSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("phone_number"), phone_number: text(32) }),
  z.strictObject({ type: z.literal("contact_name"), name: text(100) }),
  z.strictObject({
    type: z.literal("bank_account"),
    bank_code: maybe(text(20)),
    account_number: maybe(z.string().check(z.regex(/^\d{6,20}$/, "account number must be 6-20 digits"))),
  }),
  z.strictObject({ type: z.literal("merchant"), merchant_id: text(50) }),
  z.strictObject({
    type: z.literal("biller"),
    biller_name: text(100),
    customer_reference: maybe(text(50)),
  }),
  z.strictObject({ type: z.literal("own_account"), account_id: text(64) }),
  z.strictObject({ type: z.literal("self") }),
]);

/**
 * The rule a create_automation request describes (PRD §18): "keep at most
 * this much in one account, move the rest to another". Only a draft: the user
 * reviews it, saves it and switches it on with a provider mandate themselves.
 */
const RuleDraftSchema = z.strictObject({
  kind: z.literal("balance_cap"),
  source_account_id: maybe(text(64)),
  destination_account_id: maybe(text(64)),
  /** Keep at most this much in the source account (0 = move everything). */
  keep_minor: maybe(z.number().check(z.int(whole), z.minimum(0), z.maximum(Number.MAX_SAFE_INTEGER))),
  daily_limit_minor: maybe(z.number().check(z.int(whole), z.positive(), z.maximum(Number.MAX_SAFE_INTEGER))),
});

export const RULE_ACTIONS = ["pause", "resume", "stop_all"] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];

export type RuleDraft = {
  kind: "balance_cap";
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  keepMinor: Pesewas | null;
  dailyLimitMinor: Pesewas | null;
};

export const AiIntentSchema = z.strictObject({
  intent: z.enum(INTENTS),
  language: z.enum(["en", "tw", "mixed"]),
  currency: z.literal("GHS"),
  amount_minor: maybe(z.number().check(z.int(whole), z.positive(), z.maximum(Number.MAX_SAFE_INTEGER))),
  source_account_id: maybe(text(64)),
  /** ROUTE-001: "whichever account charges the lowest fee". Ignored when an account is named. */
  source_preference: maybe(z.enum(["cheapest"])),
  recipient: maybe(RecipientSchema),
  reference: maybe(text(140)),
  /** create_automation: the new rule. modify_automation: only what the user wants changed. */
  rule: maybe(RuleDraftSchema),
  /** Only with pause_automation: pause (the default), turn back on, or stop every rule. */
  rule_action: maybe(z.enum(RULE_ACTIONS)),
  missing_fields: z.optional(z.array(z.string().check(z.maxLength(64))).check(z.maxLength(20))),
  requires_recipient_verification: z.optional(z.boolean()),
  requires_confirmation: z.optional(z.boolean()),
  requires_authentication: z.optional(z.boolean()),
  /** The AI can only ever propose a draft. */
  status: z.literal("draft"),
});

export type AiIntent = z.infer<typeof AiIntentSchema>;
export type AiRecipient = z.infer<typeof RecipientSchema>;

// ---------------------------------------------------------------------------
// Layer 2: rules (what we decide)
// ---------------------------------------------------------------------------

/** Recipient after validation; phone numbers are normalised to +233 form. */
export type ValidatedRecipient =
  | { type: "phone_number"; e164: string; national: string }
  | Exclude<AiRecipient, { type: "phone_number" }>;

export type ValidatedIntent = {
  intent: IntentName;
  language: AiIntent["language"];
  currency: "GHS";
  amountMinor: Pesewas | null;
  sourceAccountId: string | null;
  /** "cheapest": the user asked for the account with the lowest fee (only when no account is named). */
  sourcePreference: "cheapest" | null;
  recipient: ValidatedRecipient | null;
  reference: string | null;
  /** create_automation: the rule as described, never active. modify_automation: the changes asked for. */
  rule: RuleDraft | null;
  /** pause_automation only. Nothing changes until the user taps to confirm in the app. */
  ruleAction: RuleAction | null;
  /** Computed by us, e.g. ["amount_minor", "recipient.customer_reference"]. */
  missingFields: string[];
  requiresRecipientVerification: boolean;
  requiresConfirmation: boolean;
  requiresAuthentication: boolean;
  status: "draft";
  /** Places the AI disagreed with our rules (useful for monitoring AI quality). */
  warnings: string[];
};

export type IntentErrorCode =
  | "invalid_json"
  | "invalid_shape"
  | "invalid_phone_number"
  | "recipient_type_not_allowed"
  | "unknown_source_account"
  | "rule_not_allowed"
  | "invalid_rule";

export type IntentError = { path: string; code: IntentErrorCode; message: string };

export type IntentResult =
  | { ok: true; intent: ValidatedIntent }
  | { ok: false; errors: IntentError[] };

export type ValidationContext = {
  /** The user's own linked account IDs. If given, source and own-account IDs must be in it. */
  accountIds?: readonly string[];
};

/**
 * Validate an AI proposal. Accepts the raw model output: either a JSON string
 * or an already-parsed value.
 */
export function validateIntent(raw: unknown, context: ValidationContext = {}): IntentResult {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return { ok: false, errors: [{ path: "", code: "invalid_json", message: "Not valid JSON." }] };
    }
  }

  const parsed = AiIntentSchema.safeParse(data);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: "invalid_shape" as const,
        message: issue.message,
      })),
    };
  }

  const ai = parsed.data;
  const rule = INTENT_RULES[ai.intent];
  const errors: IntentError[] = [];
  const warnings: string[] = [];

  // Recipient: allowed type for this intent, and a valid phone number if it is one.
  let recipient: ValidatedRecipient | null = null;
  if (ai.recipient) {
    if (!rule.recipients.includes(ai.recipient.type)) {
      errors.push({
        path: "recipient.type",
        code: "recipient_type_not_allowed",
        message: `"${ai.recipient.type}" is not a valid recipient for ${ai.intent}.`,
      });
    } else if (ai.recipient.type === "phone_number") {
      const phone = normalizeGhanaPhone(ai.recipient.phone_number);
      if (phone.ok) {
        recipient = { type: "phone_number", ...phone.phone };
      } else {
        errors.push({
          path: "recipient.phone_number",
          code: "invalid_phone_number",
          message: `Phone number problem: ${phone.error}.`,
        });
      }
    } else {
      recipient = ai.recipient;
    }
  }

  // Accounts must belong to the user (when we know the user's accounts).
  if (context.accountIds) {
    const owned = new Set(context.accountIds);
    if (ai.source_account_id && !owned.has(ai.source_account_id)) {
      errors.push({
        path: "source_account_id",
        code: "unknown_source_account",
        message: "Source account is not one of the user's linked accounts.",
      });
    }
    if (ai.recipient?.type === "own_account" && !owned.has(ai.recipient.account_id)) {
      errors.push({
        path: "recipient.account_id",
        code: "unknown_source_account",
        message: "Destination account is not one of the user's linked accounts.",
      });
    }
  }

  // A rule only belongs to creating or changing one; its accounts must be the user's and different.
  const draft = ai.rule ?? null;
  const ruleIntent = ai.intent === "create_automation" || ai.intent === "modify_automation";
  if (draft && !ruleIntent) {
    errors.push({ path: "rule", code: "rule_not_allowed", message: `A rule is not expected for ${ai.intent}.` });
  }
  if (draft && context.accountIds) {
    const owned = new Set(context.accountIds);
    for (const key of ["source_account_id", "destination_account_id"] as const) {
      const id = draft[key];
      if (id && !owned.has(id)) {
        errors.push({ path: `rule.${key}`, code: "unknown_source_account", message: "Rule account is not one of the user's linked accounts." });
      }
    }
  }
  if (draft?.source_account_id && draft.source_account_id === draft.destination_account_id) {
    errors.push({ path: "rule.destination_account_id", code: "invalid_rule", message: "A rule must move money to a different account." });
  }

  if (ai.rule_action != null && ai.intent !== "pause_automation") {
    errors.push({ path: "rule_action", code: "rule_not_allowed", message: `A rule action is not expected for ${ai.intent}.` });
  }

  if (errors.length > 0) return { ok: false, errors };

  // Missing fields: computed by us, not taken from the AI.
  const present: Record<Field, boolean> = {
    amount_minor: ai.amount_minor != null,
    source_account_id: ai.source_account_id != null,
    recipient: recipient !== null,
  };
  const missingFields: string[] = rule.required.filter((field) => !present[field]);
  if (recipient?.type === "biller" && recipient.customer_reference == null) {
    missingFields.push("recipient.customer_reference");
  }
  if (recipient?.type === "bank_account") {
    if (recipient.bank_code == null) missingFields.push("recipient.bank_code");
    if (recipient.account_number == null) missingFields.push("recipient.account_number");
  }

  if (ai.intent === "create_automation") {
    if (draft?.source_account_id == null) missingFields.push("rule.source_account_id");
    if (draft?.destination_account_id == null) missingFields.push("rule.destination_account_id");
    if (draft?.keep_minor == null) missingFields.push("rule.keep_minor");
  }

  const requiresRecipientVerification = recipient !== null && THIRD_PARTY.includes(recipient.type);

  // Report where the AI disagreed with our rules. Our values always win.
  const aiMissing = [...(ai.missing_fields ?? [])].sort();
  if (ai.missing_fields && aiMissing.join() !== [...missingFields].sort().join()) {
    warnings.push("missing_fields_overridden");
  }
  const flagChecks: [keyof AiIntent, boolean][] = [
    ["requires_recipient_verification", requiresRecipientVerification],
    ["requires_confirmation", rule.requiresConfirmation],
    ["requires_authentication", rule.requiresAuthentication],
  ];
  for (const [key, ours] of flagChecks) {
    if (ai[key] !== undefined && ai[key] !== ours) warnings.push(`${key}_overridden`);
  }

  return {
    ok: true,
    intent: {
      intent: ai.intent,
      language: ai.language,
      currency: "GHS",
      amountMinor: ai.amount_minor != null ? pesewas(ai.amount_minor) : null,
      sourceAccountId: ai.source_account_id ?? null,
      // A named account wins: the user said which one.
      sourcePreference: ai.source_account_id ? null : (ai.source_preference ?? null),
      recipient,
      reference: ai.reference ?? null,
      rule:
        ruleIntent
          ? {
              kind: "balance_cap",
              sourceAccountId: draft?.source_account_id ?? null,
              destinationAccountId: draft?.destination_account_id ?? null,
              keepMinor: draft?.keep_minor != null ? pesewas(draft.keep_minor) : null,
              dailyLimitMinor: draft?.daily_limit_minor != null ? pesewas(draft.daily_limit_minor) : null,
            }
          : null,
      ruleAction: ai.intent === "pause_automation" ? (ai.rule_action ?? "pause") : null,
      missingFields,
      requiresRecipientVerification,
      requiresConfirmation: rule.requiresConfirmation,
      requiresAuthentication: rule.requiresAuthentication,
      status: "draft",
      warnings,
    },
  };
}
