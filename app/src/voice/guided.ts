/**
 * The web side of the guided hand-off: MTN's steps for this request, from the payment-rails
 * catalog (src/rails), with the person's own number, amount and reference filled in. One source
 * for the steps, the same one the Android app and the routers use.
 *
 * Also reads a Siri Shortcut link (?intent=…): it becomes an ordinary typed request, so the
 * assistant's own checks and the confirmation card apply. A link never sends anything.
 */
import { emptyIntent } from "../../../src/rails/catalog.js";
import { routeExecution } from "../../../src/rails/router.js";
import { guidedHandoff, readShortcutLink, type ChecklistItem } from "../../../src/rails/adapters/guided-handoff.js";
import { amountForMenu } from "../../../src/rails/adapters/android-ussd.js";
import type { PaymentIntent } from "../../../src/rails/types.js";
import type { UssdHandoff } from "./ussd";

const NO_API = { collections: false, disbursements: false, flowIds: [] };

/** The catalog flow for a hand-off, or null when MTN's steps for it aren't confirmed (the person follows MTN's menu). */
export function flowFor(handoff: UssdHandoff): string | null {
  const network = handoff.network ?? "mtn";
  // Telecel's send steps are on its own page; AT doesn't publish its menu, so the person follows it.
  if (network === "telecel") return handoff.purpose === "send" ? "TELECEL_SEND_MOMO" : null;
  if (network === "at") return null;
  if (handoff.purpose === "send") return "MTN_SEND_MOMO";
  if (handoff.purpose === "balance") return "MTN_CHECK_BALANCE";
  return null;
}

/** MTN's steps for this hand-off, with the person's details. Empty: just follow MTN's menu. */
export function checklistFor(handoff: UssdHandoff): ChecklistItem[] {
  const flowId = flowFor(handoff);
  if (!flowId) return [];
  const intent: PaymentIntent | null = handoff.send
    ? {
        ...emptyIntent("SEND_MOMO"),
        recipient: { ...emptyIntent("SEND_MOMO").recipient, phone: handoff.send.national },
        amountGhs: handoff.send.amount / 100,
        // MTN asks for a reference on every transfer: the person's note, else "Payment".
        reference: handoff.send.reference,
      }
    : null;
  const decision = routeExecution({ platform: "web", isOnline: true, flowId, apiCapabilities: NO_API });
  // The dial step is the card's own button, so it isn't repeated in the list.
  return guidedHandoff(decision, intent, { platform: "web", isPhone: true }).checklist.filter((i) => i.kind !== "dial");
}

/** What a Shortcut link asks for, as words the assistant understands. Null: nothing usable. */
export function shortcutRequest(param: string | null): string | null {
  const read = readShortcutLink(param);
  if (!read) return null;
  const { intent } = read;
  if (intent.type === "SEND_MOMO" || intent.type === "SEND_OTHER_NETWORK") {
    // Anything the app's own checks refuse (a bad number, a secret-looking reference) is dropped.
    if (read.problems.length > 0) return null;
    const phone = intent.recipient.phone;
    if (!phone || intent.amountGhs === null || !(intent.amountGhs > 0)) return null;
    const amount = amountForMenu(intent.amountGhs);
    // References are plain words only (the intent checks refuse anything secret-looking).
    const ref = intent.reference && /^[\p{L}\p{N} .,'-]{1,30}$/u.test(intent.reference) ? ` for ${intent.reference}` : "";
    return `Send ${amount} cedis to ${phone}${ref}`;
  }
  if (intent.type === "CHECK_BALANCE") return "What's my MoMo balance?";
  return null;
}
