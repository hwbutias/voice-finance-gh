/**
 * Bill reminders (AUTO "recurring bills", §41 notifications).
 *
 * A reminder belongs to a saved biller: "my bill is due on day D of each
 * month; remind me N days before". It only reminds. Paying still goes through
 * the normal Bills steps and the provider's own approval.
 *
 * Dates are calendar days in Ghana time, which is UTC all year (no daylight
 * saving), so plain UTC dates are correct. Days 29-31 are not offered: every
 * month has a day 28, so a reminder never skips a short month.
 */

export const MAX_DUE_DAY = 28;
export const DAYS_BEFORE_CHOICES = [0, 1, 2, 3, 5, 7] as const;

export type ReminderSetting = { dueDay: number; daysBefore: number };

export function checkReminder(r: ReminderSetting): { ok: true } | { ok: false; message: string } {
  if (!Number.isInteger(r.dueDay) || r.dueDay < 1 || r.dueDay > MAX_DUE_DAY) return { ok: false, message: `Choose a due day from 1 to ${MAX_DUE_DAY}.` };
  if (!(DAYS_BEFORE_CHOICES as readonly number[]).includes(r.daysBefore)) return { ok: false, message: `Remind ${DAYS_BEFORE_CHOICES.join(", ")} days before.` };
  return { ok: true };
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** The next due date on or after today (YYYY-MM-DD). */
export function nextDueDate(dueDay: number, now: Date): string {
  const today = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const thisMonth = utc(today.getUTCFullYear(), today.getUTCMonth(), dueDay);
  return day(thisMonth >= today ? thisMonth : utc(today.getUTCFullYear(), today.getUTCMonth() + 1, dueDay));
}

/**
 * Is a reminder due today? Returns the due date it is for (one reminder per
 * due date), or null. From `daysBefore` days ahead up to the due day itself,
 * so opening the app late in the window still reminds.
 */
export function reminderDue(r: ReminderSetting, now: Date): string | null {
  const due = nextDueDate(r.dueDay, now);
  const remindFrom = new Date(`${due}T00:00:00Z`);
  remindFrom.setUTCDate(remindFrom.getUTCDate() - r.daysBefore);
  return day(now) >= day(remindFrom) ? due : null;
}
