/** In-browser demo: what the demo automation does becomes notifications, as the server does in API mode. */

import type { AutomationBackend, LogEntry } from "../automation/store";
import type { LocalNotifications } from "./store";

export function noticeFromLog(entry: LogEntry): Parameters<LocalNotifications["push"]> | null {
  switch (entry.kind) {
    case "incoming":
      return ["money_received", { amount_minor: entry.amount, account_name: entry.accountName }];
    case "planned":
      if (entry.result === "moved") return ["rule_moved", { amount_minor: entry.amount, counterparty: entry.destinationName, rule_name: entry.ruleName }];
      if (entry.result === "not_sent") return ["rule_failed", { amount_minor: entry.amount, counterparty: entry.destinationName, rule_name: entry.ruleName, reason: entry.reason ?? null }];
      return null;
    case "skipped":
      if (entry.reason === "mandate_expired") return ["rule_suspended", { rule_name: entry.ruleName, reason: entry.reason }];
      if (entry.reason === "daily_limit_reached" || entry.reason === "fee_exceeds_excess") return ["rule_skipped", { rule_name: entry.ruleName, reason: entry.reason }];
      return null;
    default:
      return null;
  }
}

/** Push a notification for each new log entry (the log is newest first). Returns the unsubscribe. */
export function feedFromAutomation(store: AutomationBackend, notices: LocalNotifications): () => void {
  let known = new Set(store.getState().log);
  return store.subscribe(() => {
    const log = store.getState().log;
    const fresh = log.filter((e) => !known.has(e));
    known = new Set(log);
    for (const entry of [...fresh].reverse()) {
      const notice = noticeFromLog(entry);
      if (notice) notices.push(...notice);
    }
  });
}
