/**
 * Money reminders from the chat (src/money-reminders.ts, src/server/money-reminders.ts):
 * "remind me to send Ama 50 every Friday at 6pm". The server pushes a notification at the time;
 * tapping it opens the chat with the request typed in. A reminder never sends money.
 */
import { ApiClient } from "../api/client";
import type { ReminderSchedule } from "../../../src/money-reminders.js";

export type SavedReminder = { id: string; request: string; schedule: ReminderSchedule };

export interface RemindersBackend {
  create(request: string, schedule: ReminderSchedule, language: "en" | "tw"): Promise<{ ok: true; reminder: SavedReminder; alertsOn: boolean } | { ok: false; error: string }>;
  list(): Promise<SavedReminder[] | null>;
  remove(id: string): Promise<boolean>;
}

export class ApiReminders implements RemindersBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}

  async create(request: string, schedule: ReminderSchedule, language: "en" | "tw") {
    try {
      const answer = await this.client.call<{ reminder: SavedReminder; alerts_on: boolean }>("POST", "/reminders", { request, schedule, language });
      return answer.ok ? { ok: true as const, reminder: answer.body.reminder, alertsOn: answer.body.alerts_on } : { ok: false as const, error: answer.error };
    } catch {
      return { ok: false as const, error: "unreachable" };
    }
  }

  async list() {
    try {
      const answer = await this.client.call<{ reminders: SavedReminder[] }>("GET", "/reminders");
      return answer.ok ? answer.body.reminders : null;
    } catch {
      return null;
    }
  }

  async remove(id: string) {
    try {
      return (await this.client.call("DELETE", `/reminders/${encodeURIComponent(id)}`)).ok;
    } catch {
      return false;
    }
  }
}

/** "My reminders", "show my reminders", "list reminders". */
export const asksForReminders = (words: string) => /^(?:show\s+|list\s+|see\s+|what\s+are\s+)?(?:my\s+|all\s+)?reminders\??$|^show\s+(?:me\s+)?my\s+reminders/i.test(words.trim());

/** "Stop reminder 2", "delete all my reminders", "cancel my reminders": which one (1-based), "all", or null. */
export function stopsReminder(words: string): number | "all" | null {
  const w = words.trim().toLowerCase();
  if (!/\b(stop|cancel|delete|remove|turn\s+off)\b/.test(w) || !/\breminders?\b/.test(w)) return null;
  const n = /\breminder\s+(?:number\s+)?(\d{1,2})\b/.exec(w)?.[1];
  if (n) return Number(n);
  return /\b(all|every|my\s+reminders)\b/.test(w) ? "all" : null;
}
