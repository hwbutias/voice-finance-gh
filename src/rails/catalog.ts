/**
 * The Ghana USSD and bank catalogs, checked when loaded, and lookups over them. The assistant
 * looks codes and steps up here (see ai-tool.ts) instead of inventing them.
 */
import ussdJson from "./catalog/ghana_ussd_catalog.json" with { type: "json" };
import banksJson from "./catalog/ghana_banks_catalog.json" with { type: "json" };
import { normalizeGhanaPhone } from "../phone.js";
import {
  INTENT_TYPES,
  type BankEntry,
  type BanksCatalog,
  type Carrier,
  type IntentType,
  type PaymentIntent,
  type SlotEdit,
  type StandaloneCode,
  type UssdCatalog,
  type UssdFlow,
} from "./types.js";

/** Thrown for any flow that handles a PIN, OTP, identity upgrade or similar: never automated or assisted. */
export class SensitiveFlowBlockedError extends Error {
  constructor(
    readonly flowId: string,
    readonly reason: string,
  ) {
    super(`${flowId} is blocked: ${reason}`);
    this.name = "SensitiveFlowBlockedError";
  }
}

const USSD_CODE = /^\*[0-9*]{1,20}#$/;
const VERIFICATION = new Set(["official", "press", "third_party", "not_found", "conflict", "suspended"]);
/** Statuses whose code is never handed out for dialling. */
const NOT_DIALLED = new Set(["not_found", "conflict", "suspended"]);

/** The code to dial, or null when there is none or the check didn't support it. */
export function dialableCode(entry: { ussdCode: string | null; verification: { status: string }; suspended?: { reason: string } }): string | null {
  if (entry.ussdCode === null || entry.suspended || NOT_DIALLED.has(entry.verification.status)) return null;
  return entry.ussdCode;
}
const STEP_TYPES = new Set(["LABEL_SELECT", "INPUT_PHONE", "INPUT_ACCOUNT", "INPUT_METER_ID", "INPUT_AMOUNT", "INPUT_REF", "PIN_HANDOFF", "SECURITY_CODE_HANDOFF", "READ_RESULT"]);

function safeTest(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, "i").test(text);
  } catch {
    return false;
  }
}

/** Checks a catalog's shape and safety rules; returns the problems (empty when fine). */
export function catalogProblems(catalog: UssdCatalog, banks: BanksCatalog): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const f of catalog.flows) {
    if (ids.has(f.flowId)) problems.push(`${f.flowId}: duplicate flowId`);
    ids.add(f.flowId);
    if (f.ussdCode !== null && !USSD_CODE.test(f.ussdCode)) problems.push(`${f.flowId}: bad code ${f.ussdCode}`);
    for (const s of f.steps) {
      if (!STEP_TYPES.has(s.type)) problems.push(`${f.flowId}: unknown step ${s.type}`);
      if (s.type === "LABEL_SELECT" && !(s.labels && s.labels.length > 0)) problems.push(`${f.flowId}: LABEL_SELECT without labels`);
      if (s.type === "LABEL_SELECT" && !(s.text && (s.labels ?? []).some((p) => safeTest(p, s.text!)))) problems.push(`${f.flowId}: LABEL_SELECT text missing or not matched by its labels`);
      for (const p of [...(s.labels ?? []), ...(s.moreLabels ?? [])]) {
        try {
          new RegExp(p, "i");
        } catch {
          problems.push(`${f.flowId}: bad pattern ${p}`);
        }
      }
    }
    // A driven path must end by handing over to the person (PIN or code) before any result is read.
    const handoff = f.steps.findIndex((s) => s.type === "PIN_HANDOFF" || s.type === "SECURITY_CODE_HANDOFF");
    const money = f.steps.some((s) => s.type === "INPUT_AMOUNT");
    if (money && handoff === -1) problems.push(`${f.flowId}: a money flow without a PIN hand-off`);
    if (handoff !== -1 && f.steps.slice(handoff + 1).some((s) => s.type !== "READ_RESULT")) problems.push(`${f.flowId}: steps after the hand-off`);
    for (const t of f.intentTypes) if (!(INTENT_TYPES as readonly string[]).includes(t)) problems.push(`${f.flowId}: unknown intent ${t}`);
    if (f.recoveryFlowId !== null && !catalog.flows.some((g) => g.flowId === f.recoveryFlowId)) problems.push(`${f.flowId}: recovery ${f.recoveryFlowId} missing`);
    if (f.requiredConfirmations < 1) problems.push(`${f.flowId}: needs at least one confirmation`);
    if (!f.verification || !VERIFICATION.has(f.verification.status)) problems.push(`${f.flowId}: missing verification`);
    if (f.verification?.status === "suspended" && !f.suspended) problems.push(`${f.flowId}: suspended without a reason`);
  }
  for (const c of catalog.standaloneCodes) {
    if (/PIN/i.test(c.code) && !c.blocked) problems.push(`${c.code}: a PIN inside a code must be blocked`);
    if (!c.blocked && !USSD_CODE.test(c.code)) problems.push(`${c.code}: bad code`);
    if (!c.verification || !VERIFICATION.has(c.verification.status)) problems.push(`${c.code}: missing verification`);
  }
  const bankCodes = new Set<string>();
  for (const b of banks.banks) {
    if (bankCodes.has(b.bankCode)) problems.push(`${b.bankCode}: duplicate bank`);
    bankCodes.add(b.bankCode);
    if (b.ussdCode !== null && !USSD_CODE.test(b.ussdCode)) problems.push(`${b.bankCode}: bad code ${b.ussdCode}`);
    if (!b.verification || !VERIFICATION.has(b.verification.status)) problems.push(`${b.bankCode}: missing verification`);
  }
  return problems;
}

export const USSD_CATALOG = ussdJson as UssdCatalog;
export const BANKS_CATALOG = banksJson as BanksCatalog;

{
  const problems = catalogProblems(USSD_CATALOG, BANKS_CATALOG);
  if (problems.length > 0) throw new Error(`Ghana USSD catalog is invalid:\n${problems.join("\n")}`);
}

export const bankFlowId = (bankCode: string) => `BANK_${bankCode.toUpperCase()}`;

/** A bank's USSD service as a flow (menus differ per bank and aren't confirmed, so no steps). */
function bankFlow(b: BankEntry): UssdFlow {
  return {
    flowId: bankFlowId(b.bankCode),
    intentTypes: ["SEND_BANK", "CHECK_BALANCE"],
    rail: "BANK",
    provider: b.name,
    ussdCode: b.ussdCode,
    simCarrier: "ANY",
    steps: [],
    requiredConfirmations: 1,
    timeoutSec: 120,
    recoveryFlowId: null,
    apiNeed: "none",
    needsLiveVerify: b.needsLiveVerify,
    verification: b.verification,
    notes: b.verification.note ?? "Bank menus aren't confirmed: the engine opens the code and the person goes through it.",
  };
}

export function findBankEntry(bankCode: string): BankEntry | null {
  return BANKS_CATALOG.banks.find((b) => b.bankCode === bankCode) ?? null;
}

/** Any flow by id, including the bank flows ("BANK_GCB"). Null when unknown. */
export function findFlow(flowId: string): UssdFlow | null {
  const flow = USSD_CATALOG.flows.find((f) => f.flowId === flowId);
  if (flow) return flow;
  const bank = BANKS_CATALOG.banks.find((b) => bankFlowId(b.bankCode) === flowId);
  return bank ? bankFlow(bank) : null;
}

/** The flow, or SensitiveFlowBlockedError when it is blocked. */
export function requireFlow(flowId: string): UssdFlow {
  const flow = findFlow(flowId);
  if (!flow) throw new Error(`Unknown flow ${flowId}`);
  if (flow.blocked) throw new SensitiveFlowBlockedError(flow.flowId, flow.blocked.reason);
  return flow;
}

/** Flows for an intent, optionally on one network or bank. Blocked flows are never returned. */
export function flowsFor(type: IntentType, filter: { carrier?: Carrier | null; bankCode?: string | null } = {}): UssdFlow[] {
  if (type === "SEND_BANK" && filter.bankCode) {
    const bank = findBankEntry(filter.bankCode);
    const viaWallet = USSD_CATALOG.flows.filter((f) => f.intentTypes.includes("SEND_BANK") && !f.blocked && (!filter.carrier || f.simCarrier === filter.carrier));
    return [...(bank ? [bankFlow(bank)] : []), ...viaWallet];
  }
  return USSD_CATALOG.flows.filter(
    (f) => !f.blocked && f.intentTypes.includes(type) && (!filter.carrier || f.simCarrier === filter.carrier || f.simCarrier === "ANY"),
  );
}

export function standaloneCodes(carrier?: Carrier): StandaloneCode[] {
  return USSD_CATALOG.standaloneCodes.filter((c) => !carrier || c.carrier === carrier);
}

/** "tel:*170%23": '#' must be encoded or the phone drops everything after it. */
export function telUrl(code: string): string {
  if (!USSD_CODE.test(code)) throw new Error(`Not a USSD code: ${code}`);
  return `tel:${code.replace(/#/g, "%23")}`;
}

// ---- Intents ----------------------------------------------------------------------------------

/**
 * Prefix hints only. Ghana has mobile number portability, so a number can move networks: the
 * network is confirmed by the person or a name check, never locked from these.
 */
const PREFIX_HINTS: Record<string, Carrier> = {
  "024": "MTN", "025": "MTN", "053": "MTN", "054": "MTN", "055": "MTN", "059": "MTN",
  "020": "TELECEL", "050": "TELECEL",
  "026": "AT", "027": "AT", "056": "AT", "057": "AT",
};

export function networkHint(phone: string): Carrier | null {
  const p = normalizeGhanaPhone(phone);
  return p.ok ? (PREFIX_HINTS[p.phone.national.slice(0, 3)] ?? null) : null;
}

export function emptyIntent(type: IntentType, spokenLanguage: "en" | "tw" = "en"): PaymentIntent {
  return {
    type,
    sourceCarrier: null,
    recipient: { query: null, phone: null, name: null, bankCode: null, accountNumber: null, meterId: null, customerId: null },
    networkOverride: null,
    networkSource: null,
    amountGhs: null,
    reference: null,
    extraConfirmation: false,
    spokenLanguage,
  };
}

const PIN_LIKE = /\b(pin|otp|passcode|password|secret|security code)\b/i;

/** Problems that stop an intent from going to a rail (empty: ready to confirm). */
export function intentProblems(intent: PaymentIntent): string[] {
  const p: string[] = [];
  if (!(INTENT_TYPES as readonly string[]).includes(intent.type)) p.push("unknown intent type");
  const needsAmount = ["SEND_MOMO", "SEND_OTHER_NETWORK", "SEND_BANK", "PAY_MERCHANT", "PAY_BILL_ECG", "PAY_BILL_GWL", "PAY_BILL_OTHER", "BUY_AIRTIME"].includes(intent.type);
  if (needsAmount) {
    if (intent.amountGhs === null) p.push("amount missing");
    else if (!(intent.amountGhs > 0) || Math.round(intent.amountGhs * 100) !== intent.amountGhs * 100) p.push("amount must be positive, to the pesewa");
  }
  if (intent.type === "SEND_MOMO" || intent.type === "SEND_OTHER_NETWORK") {
    if (!intent.recipient.phone || !normalizeGhanaPhone(intent.recipient.phone).ok) p.push("recipient phone missing or not a Ghana number");
  }
  if (intent.type === "SEND_BANK" && (!intent.recipient.bankCode || !findBankEntry(intent.recipient.bankCode) || !intent.recipient.accountNumber)) p.push("bank or account missing");
  if (intent.type === "PAY_BILL_ECG" && !(intent.recipient.meterId && /^\d{11,13}$/.test(intent.recipient.meterId))) p.push("ECG meter number must be 11 to 13 digits");
  if (intent.type === "PAY_BILL_GWL" && !(intent.recipient.customerId && /^\d{12}$/.test(intent.recipient.customerId))) p.push("Ghana Water customer ID must be 12 digits");
  if (intent.type === "ALLOW_CASH_OUT" && !intent.extraConfirmation) p.push("allowing a cash-out needs a second confirmation");
  if (intent.networkOverride && intent.networkSource === "prefix_hint") p.push("network can't be locked from a prefix: confirm it with the person");
  if (intent.reference && (intent.reference.length > 30 || PIN_LIKE.test(intent.reference))) p.push("reference too long or looks like a secret");
  return p;
}

/** One field changes ("make it 2 cedis"); every other field is kept. */
export function applySlotEdit(intent: PaymentIntent, edit: SlotEdit): PaymentIntent {
  switch (edit.field) {
    case "amountGhs":
      return { ...intent, amountGhs: edit.value };
    case "reference":
      return { ...intent, reference: edit.value };
    case "recipient.phone": {
      const p = normalizeGhanaPhone(edit.value);
      // A new number: its network must be confirmed again.
      return { ...intent, recipient: { ...intent.recipient, phone: p.ok ? p.phone.national : edit.value }, networkOverride: null, networkSource: null };
    }
    case "recipient.name":
      return { ...intent, recipient: { ...intent.recipient, name: edit.value } };
    case "networkOverride":
      return { ...intent, networkOverride: edit.value, networkSource: "user" };
    case "sourceCarrier":
      return { ...intent, sourceCarrier: edit.value };
  }
}
