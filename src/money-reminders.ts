/**
 * Money reminders: "remind me to send Ama 50 every Friday at 6pm", "every month on the 1st send
 * my landlord 500". The real-mode stand-in for automatic rules until a payment partner can move
 * money by itself: at the time, the phone gets a notification, and tapping it opens the chat with
 * the request typed in. The person still confirms and approves on their own phone. Nothing is
 * ever sent by a reminder.
 *
 * Times are Ghana time, which is UTC all year (no daylight saving). Monthly days stop at 28 so a
 * reminder never skips a short month.
 */

export type ReminderSchedule = {
  kind: "daily" | "weekly" | "monthly";
  /** weekly: 0 Sunday … 6 Saturday; monthly: 1 … 28; daily: null. */
  day: number | null;
  hour: number;
  minute: number;
};

export const MAX_REMINDERS = 10;
export const MAX_REQUEST_LENGTH = 160;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const SEND = /\b(send|sendi|transfer|pay|give|dash|momo|buy|top\s?up|soma|kɔma|koma)\b/i;

export function checkSchedule(s: ReminderSchedule): boolean {
  if (!Number.isInteger(s.hour) || s.hour < 0 || s.hour > 23 || !Number.isInteger(s.minute) || s.minute < 0 || s.minute > 59) return false;
  if (s.kind === "daily") return s.day === null;
  if (s.kind === "weekly") return Number.isInteger(s.day) && s.day! >= 0 && s.day! <= 6;
  return Number.isInteger(s.day) && s.day! >= 1 && s.day! <= 28;
}

/** "7pm", "7:30 am", "19:00", "noon": hour and minute, or null. */
function timeIn(text: string): { hour: number; minute: number } | null {
  if (/\b(noon|midday)\b/i.test(text)) return { hour: 12, minute: 0 };
  const m = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(text) ?? /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i.exec(text);
  if (!m) {
    if (/\bmorning\b/i.test(text)) return { hour: 8, minute: 0 };
    if (/\bevening\b/i.test(text)) return { hour: 18, minute: 0 };
    if (/\bnight\b/i.test(text)) return { hour: 20, minute: 0 };
    return null;
  }
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const half = m[3]?.toLowerCase().replace(/\./g, "");
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** "every Friday", "every month on the 5th", "on the 1st of every month", "every day", "weekly": the repeat, or null. */
function repeatIn(text: string): Omit<ReminderSchedule, "hour" | "minute"> | null {
  const t = text.toLowerCase();
  const weekday = WEEKDAYS.findIndex((d) => new RegExp(`\\b(?:every|each|on)\\s+${d}s?\\b|\\b${d}s\\b`).test(t));
  if (weekday >= 0) return { kind: "weekly", day: weekday };
  const dayOfMonth = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?:every|each|the)\s+month\b|\b(?:every|each)\s+month\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b|\bon\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b.*\b(?:every|each)\s+month\b/.exec(t);
  if (dayOfMonth) {
    const d = Number(dayOfMonth[1] ?? dayOfMonth[2] ?? dayOfMonth[3]);
    return d >= 1 && d <= 28 ? { kind: "monthly", day: d } : null;
  }
  if (/\b(?:every|each)\s+month\b|\bmonthly\b|\bmonth\s+end\b|\bend\s+of\s+(?:every|each|the)\s+month\b/.test(t)) return { kind: "monthly", day: /\bend\b/.test(t) ? 28 : 1 };
  if (/\b(?:every|each)\s+week\b|\bweekly\b/.test(t)) return { kind: "weekly", day: 1 };
  if (/\b(?:every|each)\s+(?:day|morning|evening|night)\b|\bdaily\b/.test(t)) return { kind: "daily", day: null };
  return null;
}

/**
 * A reminder in some words, or null. It must be a repeat ("every…") of a payment ("send…"), so
 * "send Ama 50" alone stays an ordinary request. The request is what the chat is asked at the time.
 */
export function reminderIn(text: string): { request: string; schedule: ReminderSchedule } | null {
  const words = text.trim();
  if (words.length > 300 || !SEND.test(words)) return null;
  const repeat = repeatIn(words);
  if (!repeat) return null;
  const time = timeIn(words) ?? { hour: 9, minute: 0 };
  const request = words
    .replace(/^(?:please\s+)?(?:(?:can|could)\s+you\s+)?(?:set\s+(?:up\s+)?a\s+reminder\s+(?:for\s+me\s+)?to\s+|remind\s+me\s+to\s+|remind\s+me\s+)/i, "")
    .replace(/,?\s*\b(?:remind\s+me|and\s+remind\s+me)\b.*$/i, "")
    .replace(/\b(?:every|each)\s+(?:day|morning|evening|night|week|month)\b(?:\s+on\s+the\s+\d{1,2}(?:st|nd|rd|th)?)?/gi, " ")
    .replace(/\b(?:on\s+)?(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:every|each|the)\s+month\b/gi, " ")
    .replace(/\b(?:every|each|on)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b|\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s\b/gi, " ")
    .replace(/\b(?:daily|weekly|monthly)\b/gi, " ")
    .replace(/\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:at\s+)?(?:noon|midday)\b|\bin\s+the\s+(?:morning|evening)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.-]+|[\s,.-]+$/g, "");
  if (!SEND.test(request) || request.length < 4 || request.length > MAX_REQUEST_LENGTH) return null;
  return { request: request.charAt(0).toUpperCase() + request.slice(1), schedule: { ...repeat, ...time } };
}

/** The next time on or after `after` (exclusive of the exact same minute already passed). */
export function nextAt(s: ReminderSchedule, after: Date): Date {
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, s.hour, s.minute));
  const y = after.getUTCFullYear();
  const m = after.getUTCMonth();
  const d = after.getUTCDate();
  if (s.kind === "daily") {
    const today = at(y, m, d);
    return today > after ? today : at(y, m, d + 1);
  }
  if (s.kind === "weekly") {
    const diff = (s.day! - after.getUTCDay() + 7) % 7;
    const candidate = at(y, m, d + diff);
    return candidate > after ? candidate : at(y, m, d + diff + 7);
  }
  const thisMonth = at(y, m, s.day!);
  return thisMonth > after ? thisMonth : at(y, m + 1, s.day!);
}

const pad = (n: number) => String(n).padStart(2, "0");
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TW_DAYS = ["Kwasiada", "Dwoada", "Benada", "Wukuada", "Yawoada", "Efiada", "Memeneda"];

/** "every Friday at 18:00", "on the 1st of every month at 09:00". */
export function describeSchedule(s: ReminderSchedule, en: boolean): string {
  const time = `${pad(s.hour)}:${pad(s.minute)}`;
  if (s.kind === "daily") return en ? `every day at ${time}` : `da biara ${time}`;
  if (s.kind === "weekly") return en ? `every ${EN_DAYS[s.day!]} at ${time}` : `${TW_DAYS[s.day!]} biara ${time}`;
  return en ? `on the ${ordinal(s.day!)} of every month at ${time}` : `bosome biara da ${s.day} ${time}`;
}
