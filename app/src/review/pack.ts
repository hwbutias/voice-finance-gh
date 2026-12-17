/**
 * The whole Twi review pack: screen text (from the app's strings) plus worked examples of
 * notifications and the spoken sign-up steps, which a developer updates by hand.
 */

import { NOTIFICATION_KINDS, type NotificationData } from "../../../src/notifications.js";
import { STRINGS, TWI_DRAFT } from "../i18n";
import { noticeText } from "../notifications/text";
import { STEPS } from "../onboarding/flow";
import { stepScript } from "../onboarding/spoken";
import { exampleRow, reviewRows, type ReviewRow } from "./twi";

const SAMPLE: NotificationData = {
  amount_minor: 5000,
  counterparty: "Ama Mensah",
  account_name: "MTN MoMo",
  rule_name: "Save my extra",
  reason: "daily_limit_reached",
  reference: "TX-1234",
  reference_masked: "••••4521",
  due_date: "2026-12-24",
  device: "a Samsung phone",
  ends_at: "2026-12-18T09:00:00Z",
};

export function packRows(): ReviewRow[] {
  const rows = reviewRows(STRINGS.en, TWI_DRAFT);
  for (const kind of NOTIFICATION_KINDS) {
    const n = { id: "x", kind, data: { ...SAMPLE, ...(kind === "money_received" ? { cash: "cash_in" as const } : {}) }, createdAt: "2026-12-17T10:00:00Z", read: false };
    const en = noticeText(n, true);
    const tw = noticeText(n, false);
    rows.push(exampleRow(`notifications_text.${kind}.title`, en.title, tw.title));
    rows.push(exampleRow(`notifications_text.${kind}.body`, en.body, tw.body));
  }
  for (const step of STEPS) {
    const context = { typedPhone: step === "phone" ? "024 412 3456" : null, sentTo: "024 412 3456" };
    rows.push(exampleRow(`spoken_signup.${step}`, stepScript(step, "en", context), stepScript(step, "tw", context)));
  }
  return rows;
}
