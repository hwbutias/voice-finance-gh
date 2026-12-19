/**
 * AndroidUssdAdapter: turns a route decision into the plan the Android app already runs.
 *
 * The bridge is the existing one (window.VFNative in android/.../MainActivity.java):
 * runUssd(id, planJson) drives the menu by its words and stops at the PIN (UssdDriver.java), and
 * dial(id, code) only opens the code. So no new native interface is needed: this file produces
 * exactly the JSON runUssd reads (code, menu, number, amount, reference, readOnly). The app adds
 * its words for the status card and whether to speak.
 */
import { normalizeGhanaPhone } from "../../phone.js";
import { requireFlow } from "../catalog.js";
import type { PaymentIntent, RouteDecision } from "../types.js";
import { toPesewas } from "./api-push.js";

export type NativeUssdPlan = {
  code: string;
  /** Menu options to choose, by their words (UssdDriver.sameLabel). */
  menu: string[];
  number: string | null;
  amount: string | null;
  reference: string | null;
  readOnly: boolean;
};

export type NativeAction = { kind: "run"; plan: NativeUssdPlan } | { kind: "dial"; code: string };

/** "5" or "5.50": how amounts are typed into the menus. */
export function amountForMenu(amountGhs: number): string {
  const p = toPesewas(amountGhs);
  return p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2);
}

/** What to ask the Android app to do for an ANDROID_USSD decision. */
export function nativeActionFor(decision: RouteDecision, intent: PaymentIntent | null): NativeAction {
  if (decision.rail !== "ANDROID_USSD" || !decision.telUrl) throw new Error(`Not an Android USSD decision: ${decision.rail}`);
  const flow = requireFlow(decision.flowId);
  const code = decision.telUrl.slice("tel:".length).replace(/%23/g, "#");
  if (decision.mode !== "drive_to_pin") return { kind: "dial", code };

  const menu = flow.steps.filter((s) => s.type === "LABEL_SELECT").map((s) => s.text!);
  const needs = (t: string) => flow.steps.some((s) => s.type === t);
  const phone = intent?.recipient.phone ? normalizeGhanaPhone(intent.recipient.phone) : null;
  if (needs("INPUT_PHONE") && !(phone && phone.ok)) return { kind: "dial", code };
  if (needs("INPUT_AMOUNT") && (intent?.amountGhs ?? null) === null) return { kind: "dial", code };

  return {
    kind: "run",
    plan: {
      code,
      menu,
      number: needs("INPUT_PHONE") && phone?.ok ? phone.phone.national : null,
      amount: needs("INPUT_AMOUNT") ? amountForMenu(intent!.amountGhs!) : null,
      // MTN and Telecel ask for a reference on every transfer: the person's note, else "Payment".
      reference: needs("INPUT_REF") ? intent?.reference || "Payment" : null,
      // readOnly makes the app take the first screen as the answer (like *124#), so only with no menu
      // to walk; a menu flow without a PIN (transaction status) ends when its last screen arrives.
      readOnly: menu.length === 0 && !needs("INPUT_PHONE") && !needs("INPUT_AMOUNT") && !needs("PIN_HANDOFF"),
    },
  };
}
