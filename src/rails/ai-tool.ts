/**
 * How a conversational model uses the catalog: by looking it up (tool calls), never from memory.
 * Provider-neutral JSON Schema tool definitions, a short system instruction, and the handler that
 * answers the calls from the catalog. No model is called here (the app's keyword rules use the
 * same lookups).
 */
import { BANKS_CATALOG, dialableCode, flowsFor, standaloneCodes } from "./catalog.js";
import { INTENT_TYPES, type Carrier, type IntentType } from "./types.js";

const CARRIERS = ["MTN", "TELECEL", "AT"] as const;

export const PAYMENT_INTENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["type", "sourceCarrier", "recipient", "networkOverride", "networkSource", "amountGhs", "reference", "extraConfirmation", "spokenLanguage"],
  properties: {
    type: { enum: [...INTENT_TYPES] },
    sourceCarrier: { enum: [...CARRIERS, null] },
    recipient: {
      type: "object",
      additionalProperties: false,
      required: ["query", "phone", "name", "bankCode", "accountNumber", "meterId", "customerId"],
      properties: {
        query: { type: ["string", "null"], description: "The words the person used for the recipient, e.g. \"Ama\"." },
        phone: { type: ["string", "null"], pattern: "^0[25]\\d{8}$" },
        name: { type: ["string", "null"] },
        bankCode: { type: ["string", "null"], description: "A bankCode from list_banks." },
        accountNumber: { type: ["string", "null"], pattern: "^\\d{10,16}$" },
        meterId: { type: ["string", "null"], pattern: "^\\d{11,13}$" },
        customerId: { type: ["string", "null"], pattern: "^\\d{12}$" },
      },
    },
    networkOverride: { enum: [...CARRIERS, null], description: "Only when the person said the network. Never from the number's prefix." },
    networkSource: { enum: ["user", "name_enquiry", null] },
    amountGhs: { type: ["number", "null"], exclusiveMinimum: 0, multipleOf: 0.01 },
    reference: { type: ["string", "null"], maxLength: 30 },
    extraConfirmation: { type: "boolean", description: "ALLOW_CASH_OUT only: true after the person confirmed twice." },
    spokenLanguage: { enum: ["en", "tw"] },
  },
} as const;

export const CATALOG_TOOLS = [
  {
    name: "lookup_ussd_flow",
    description: "The USSD code, steps and safety notes for a request type on a network or bank. Use it before mentioning any code.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["intentType"],
      properties: {
        intentType: { enum: [...INTENT_TYPES] },
        carrier: { enum: [...CARRIERS] },
        bankCode: { type: "string" },
      },
    },
  },
  {
    name: "list_banks",
    description: "Banks in the catalog with their bankCode and USSD code.",
    input_schema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "list_standalone_codes",
    description: "Single telco codes (e.g. airtime balance) for a network, with their confirmed purpose or null.",
    input_schema: { type: "object", additionalProperties: false, properties: { carrier: { enum: [...CARRIERS] } } },
  },
  {
    name: "propose_payment_intent",
    description: "Return the request as one canonical English PaymentIntent. The app checks it and shows the person a confirmation; nothing is sent by this.",
    input_schema: PAYMENT_INTENT_JSON_SCHEMA,
  },
] as const;

export const CATALOG_SYSTEM_INSTRUCTION = [
  "You turn what a person in Ghana says (English, Asante Twi or a mix) into one PaymentIntent in English JSON, via propose_payment_intent.",
  "Never state a USSD code, menu step or bank code from memory: call lookup_ussd_flow, list_banks or list_standalone_codes. If the lookup has nothing, say it isn't available.",
  "Never ask for, repeat, store or type a PIN, OTP, ATM voucher or any security code. The person types those on their network's or bank's own screen.",
  "Never set networkOverride from a number's prefix: numbers can move networks. Ask, or leave it null.",
  "For a change like \"make it 2 cedis\", change only that field and keep the rest.",
  "Never claim a payment happened: only the provider's final status says so. Entries marked needsLiveVerify must be described as not yet tested on a real line; a null ussdCode means the code couldn't be confirmed, so don't offer one.",
].join("\n");

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

export function handleCatalogTool(name: string, args: Record<string, unknown>): ToolResult {
  switch (name) {
    case "lookup_ussd_flow": {
      const type = args.intentType;
      if (typeof type !== "string" || !(INTENT_TYPES as readonly string[]).includes(type)) return { ok: false, error: "unknown intentType" };
      const carrier = typeof args.carrier === "string" && (CARRIERS as readonly string[]).includes(args.carrier) ? (args.carrier as Carrier) : null;
      const bankCode = typeof args.bankCode === "string" ? args.bankCode : null;
      const flows = flowsFor(type as IntentType, { carrier, bankCode }).map((f) => ({
        flowId: f.flowId,
        provider: f.provider,
        // Only a code the check supported; otherwise null with the reason in verification.
        ussdCode: dialableCode(f),
        verification: f.verification.status,
        suspended: f.suspended?.reason ?? null,
        simCarrier: f.simCarrier,
        menuPathKnown: f.steps.length > 0,
        steps: f.steps.map((s) => s.type),
        requiredConfirmations: f.requiredConfirmations,
        needsLiveVerify: f.needsLiveVerify,
        notes: f.notes ?? null,
      }));
      return { ok: true, data: flows.length > 0 ? flows : { none: "No flow in the catalog for this request." } };
    }
    case "list_banks":
      return {
        ok: true,
        data: BANKS_CATALOG.banks.map((b) => ({ bankCode: b.bankCode, name: b.name, ussdCode: dialableCode(b), verification: b.verification.status, needsLiveVerify: b.needsLiveVerify })),
      };
    case "list_standalone_codes": {
      const carrier = typeof args.carrier === "string" && (CARRIERS as readonly string[]).includes(args.carrier) ? (args.carrier as Carrier) : undefined;
      return { ok: true, data: standaloneCodes(carrier).filter((c) => !c.blocked).map((c) => ({ code: c.code, carrier: c.carrier, purpose: c.purpose, verification: c.verification.status, needsLiveVerify: c.needsLiveVerify })) };
    }
    default:
      return { ok: false, error: `unknown tool ${name}` };
  }
}
