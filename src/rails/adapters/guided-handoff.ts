/**
 * GuidedHandoffAdapter (iOS and web): the phone's own call screen opens with the code
 * ("tel:*170%23"), and the person follows a checklist with copy buttons. iOS and browsers can't
 * dial USSD silently or read its screens, so nothing here pretends to.
 *
 * Items are structured (kind + value), not sentences: the app words them in English or Twi.
 *
 * Siri: an iOS App Intent needs a native iOS app, which doesn't exist yet. Until then a Shortcut
 * can open shortcutLink(): the web app reads the intent, checks it, and shows the confirmation
 * card. Nothing is ever sent from a link.
 */
import { normalizeGhanaPhone } from "../../phone.js";
import { intentProblems, requireFlow } from "../catalog.js";
import { INTENT_TYPES, type PaymentIntent, type Platform, type RouteDecision } from "../types.js";
import { amountForMenu } from "./android-ussd.js";

export type ChecklistItem =
  | { kind: "dial"; code: string }
  | { kind: "choose"; option: string }
  | { kind: "enter_phone"; phone: string; again: boolean }
  | { kind: "enter_amount"; amount: string }
  | { kind: "enter_reference"; reference: string }
  /** The person types their PIN on the network's screen. Never shared, not even with the app. */
  | { kind: "pin_on_network_screen" }
  /** The network shows a code (e.g. an ATM voucher): the person uses it; never shared. */
  | { kind: "security_code_on_screen" }
  | { kind: "wait_for_confirmation" }
  /** The menu path isn't confirmed: follow the network's menu. */
  | { kind: "follow_menu" };

export type CopyItem = { field: "code" | "phone" | "amount" | "reference" | "account" | "meter"; value: string };

export type GuidedHandoff = {
  /** null on a computer: show the code to dial on the phone instead. */
  telUrl: string | null;
  code: string;
  checklist: ChecklistItem[];
  copy: CopyItem[];
  warnings: ("not_tested_on_a_real_line" | "code_from_press_only" | "code_from_third_parties_only")[];
};

export function guidedHandoff(decision: RouteDecision, intent: PaymentIntent | null, device: { platform: Platform; isPhone: boolean }): GuidedHandoff {
  if (decision.rail !== "GUIDED_HANDOFF" || !decision.telUrl) throw new Error(`Not a guided hand-off: ${decision.rail}`);
  const flow = requireFlow(decision.flowId);
  const code = decision.telUrl.slice("tel:".length).replace(/%23/g, "#");
  const phone = intent?.recipient.phone ? normalizeGhanaPhone(intent.recipient.phone) : null;
  const national = phone && phone.ok ? phone.phone.national : null;
  const amount = intent?.amountGhs != null ? amountForMenu(intent.amountGhs) : null;
  const reference = intent?.reference || null;

  const checklist: ChecklistItem[] = [{ kind: "dial", code }];
  let phoneSteps = 0;
  if (flow.steps.length === 0) checklist.push({ kind: "follow_menu" });
  for (const s of flow.steps) {
    switch (s.type) {
      case "LABEL_SELECT":
        checklist.push({ kind: "choose", option: s.text! });
        break;
      case "INPUT_PHONE":
        if (national) checklist.push({ kind: "enter_phone", phone: national, again: phoneSteps++ > 0 });
        break;
      case "INPUT_AMOUNT":
        if (amount) checklist.push({ kind: "enter_amount", amount });
        break;
      case "INPUT_REF":
        checklist.push({ kind: "enter_reference", reference: reference ?? "Payment" });
        break;
      case "PIN_HANDOFF":
        checklist.push({ kind: "pin_on_network_screen" });
        break;
      case "SECURITY_CODE_HANDOFF":
        checklist.push({ kind: "security_code_on_screen" });
        break;
      case "READ_RESULT":
        checklist.push({ kind: "wait_for_confirmation" });
        break;
      default:
        break;
    }
  }
  if (flow.steps.length === 0 && intent) {
    if (national) checklist.push({ kind: "enter_phone", phone: national, again: false });
    if (amount) checklist.push({ kind: "enter_amount", amount });
    checklist.push({ kind: "pin_on_network_screen" });
  }

  const copy: CopyItem[] = [
    { field: "code", value: code },
    ...(national ? [{ field: "phone" as const, value: national }] : []),
    ...(amount ? [{ field: "amount" as const, value: amount }] : []),
    ...(reference ? [{ field: "reference" as const, value: reference }] : []),
    ...(intent?.recipient.accountNumber ? [{ field: "account" as const, value: intent.recipient.accountNumber }] : []),
    ...(intent?.recipient.meterId ? [{ field: "meter" as const, value: intent.recipient.meterId }] : []),
  ];

  const warnings: GuidedHandoff["warnings"] = [];
  if (decision.needsLiveVerify) warnings.push("not_tested_on_a_real_line");
  if (decision.verification === "press") warnings.push("code_from_press_only");
  if (decision.verification === "third_party") warnings.push("code_from_third_parties_only");

  return { telUrl: device.isPhone ? decision.telUrl : null, code, checklist, copy, warnings };
}

// ---- Siri Shortcuts (until there is a native iOS app) ------------------------------------------

const toBase64Url = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

/** A link a Shortcut can open: the web app shows the intent's confirmation card. */
export function shortcutLink(baseUrl: string, intent: PaymentIntent): string {
  const url = new URL(baseUrl);
  url.searchParams.set("intent", toBase64Url(JSON.stringify(intent)));
  return url.toString();
}

/** Reads a Shortcut's intent. Never sends anything: the caller shows it for confirmation. */
export function readShortcutLink(param: string | null): { intent: PaymentIntent; problems: string[] } | null {
  if (!param || param.length > 4000) return null;
  try {
    const raw = JSON.parse(fromBase64Url(param)) as Partial<PaymentIntent>;
    if (typeof raw !== "object" || raw === null || !(INTENT_TYPES as readonly string[]).includes(String(raw.type)) || typeof raw.recipient !== "object" || raw.recipient === null) return null;
    const intent = raw as PaymentIntent;
    // A link can't carry a second confirmation: the person gives it in the app.
    const safe: PaymentIntent = { ...intent, extraConfirmation: false };
    return { intent: safe, problems: intentProblems(safe) };
  } catch {
    return null;
  }
}
