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
  kind: "daily" | "weekly" | "monthly" | "once";
  /** weekly: 0 Sunday … 6 Saturday; monthly: 1 … 28; daily and once: null. */
  day: number | null;
  hour: number;
  minute: number;
  /** once: the date (YYYY-MM-DD, Ghana time = UTC). */
  on?: string | null | undefined;
};

export const MAX_REMINDERS = 10;
export const MAX_REQUEST_LENGTH = 160;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const SEND = /\b(send|sendi|transfer|pay|give|dash|momo|buy|top\s?up|soma|kɔma|koma)\b/i;

export function checkSchedule(s: ReminderSchedule): boolean {
  if (!Number.isInteger(s.hour) || s.hour < 0 || s.hour > 23 || !Number.isInteger(s.minute) || s.minute < 0 || s.minute > 59) return false;
  if (s.kind === "once") return s.day === null && typeof s.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.on) && !Number.isNaN(Date.parse(`${s.on}T00:00:00Z`));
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
  const weekday = WEEKDAYS.findIndex((d) => new RegExp(`\\b(?:every|each)\\s+${d}s?\\b|\\b(?:on\\s+)?${d}s\\b`).test(t));
  if (weekday >= 0) return { kind: "weekly", day: weekday };
  const dayOfMonth = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?:every|each|the)\s+month\b|\b(?:every|each)\s+month\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b|\bon\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b.*\b(?:every|each)\s+month\b/.exec(t);
  if (dayOfMonth) {
    const d = Number(dayOfMonth[1] ?? dayOfMonth[2] ?? dayOfMonth[3]);
    return d >= 1 && d <= 28 ? { kind: "monthly", day: d } : null;
  }
  if (/\b(?:every|each)\s+month\b|\bmonthly\b|\bend\s+of\s+(?:every|each)\s+month\b/.test(t)) return { kind: "monthly", day: /\bend\b/.test(t) ? 28 : 1 };
  if (/\b(?:every|each)\s+week\b|\bweekly\b/.test(t)) return { kind: "weekly", day: 1 };
  if (/\b(?:every|each)\s+(?:day|morning|evening|night)\b|\bdaily\b/.test(t)) return { kind: "daily", day: null };
  return null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** "tomorrow", "today", "tonight", "on Friday", "next Friday", "on the 25th", "at the end of the month": one date, or null. */
function onceIn(text: string, now: Date): string | null {
  const t = text.toLowerCase();
  const day = (offset: number) => iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset)));
  if (/\btomorrow\b|\bɔkyena\b/.test(t)) return day(1);
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b|\bɛnnɛ\b/.test(t)) return day(0);
  const weekday = WEEKDAYS.findIndex((d) => new RegExp(`\\b(?:on|this|next|by)\\s+${d}\\b`).test(t));
  if (weekday >= 0) {
    const ahead = (weekday - now.getUTCDay() + 7) % 7 || 7;
    return day(/\bnext\s/.test(t) && ahead < 7 ? ahead + 7 : ahead);
  }
  if (/\bend of (?:the |this )?month\b|\bmonth[\s-]end\b/.test(t)) return iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)));
  // "on 10 January", "on the 3rd of March", "on January 10": the next such date (days up to 31).
  const named = new RegExp(`\\bon\\s+(?:the\\s+)?(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join("|")})[a-z]*|(${MONTHS.join("|")})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?)\\b`).exec(t);
  if (named) {
    const d = Number(named[1] ?? named[4]);
    const m = MONTHS.indexOf((named[2] ?? named[3])!);
    const at = (y: number) => new Date(Date.UTC(y, m, d));
    if (d < 1 || at(now.getUTCFullYear()).getUTCDate() !== d) return null;
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return iso(at(now.getUTCFullYear()).getTime() >= today ? at(now.getUTCFullYear()) : at(now.getUTCFullYear() + 1));
  }
  const date = /\bon\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if (date) {
    const d = Number(date[1]);
    if (d < 1 || d > 28) return null;
    const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), d));
    return iso(thisMonth.getTime() >= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) ? thisMonth : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, d)));
  }
  return null;
}

/**
 * "My DStv is due on the 12th", "ECG bill is due on the 25th of every month", "my rent is due
 * on the 1st": a monthly reminder the day before it's due, at 9am (monthly days stop at 28).
 */
function billDueIn(words: string): { request: string; schedule: ReminderSchedule } | null {
  const m = /^(?:please\s+)?(?:remind\s+me\s+(?:that\s+|when\s+)?)?(?:my\s+|the\s+|our\s+)?(.{2,40}?)\s+(?:bill\s+|subscription\s+|payment\s+)?(?:is|are)\s+(?:always\s+)?due\s+(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s+(?:of\s+)?(?:every|each|the)\s+month)?(?:\s+every\s+month)?[.!]?$/i.exec(words);
  if (!m) return null;
  const due = Number(m[2]);
  if (due < 1 || due > 31) return null;
  const day = due === 1 ? 28 : Math.min(28, due - 1);
  const thing = m[1]!.replace(/\s+bill$/i, "").trim();
  if (/\d/.test(thing)) return null;
  const isBill = /\b(?:ecg|dstv|gotv|startimes|water|gwcl|light|electricity|prepaid|internet|wi-?fi|fibre|tv)\b/i.test(thing);
  return { request: isBill ? `Pay my ${thing} bill` : `Pay my ${thing}`, schedule: { kind: "monthly", day, hour: 9, minute: 0 } };
}

/**
 * A reminder in some words, or null: a repeat ("every Friday…") or one date ("tomorrow", "on
 * Friday"). With "remind me to…" any task works ("check my spending"); without it, only a payment
 * ("send Ama 50 every Friday"), so "send Ama 50" alone stays an ordinary request. The request is
 * what the chat is asked at the time.
 */
export function reminderIn(text: string, now: Date = new Date()): { request: string; schedule: ReminderSchedule } | null {
  const words = text.trim();
  const due = billDueIn(words);
  if (due) return due;
  const asked = /^(?:please\s+)?(?:(?:can|could)\s+you\s+)?(?:remind\s+me|set\s+(?:up\s+)?a\s+reminder)\b/i.test(words);
  if (words.length > 300 || (!asked && !SEND.test(words))) return null;
  const once = repeatIn(words) ? null : onceIn(words, now);
  const repeat: Omit<ReminderSchedule, "hour" | "minute"> | null = repeatIn(words) ?? (once ? { kind: "once", day: null, on: once } : null);
  if (!repeat) return null;
  const time = timeIn(words) ?? (/\btonight\b/i.test(words) ? { hour: 20, minute: 0 } : { hour: 9, minute: 0 });
  const request = words
    .replace(/^(?:please\s+)?(?:(?:can|could)\s+you\s+)?(?:set\s+(?:up\s+)?a\s+reminder\s+(?:for\s+me\s+)?to\s+|remind\s+me\s+to\s+|remind\s+me\s+)/i, "")
    .replace(/,?\s*\b(?:remind\s+me|and\s+remind\s+me)\b.*$/i, "")
    .replace(/\b(?:on\s+)?(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:every|each|the)\s+month\b/gi, " ")
    .replace(/\b(?:every|each)\s+(?:day|morning|evening|night|week|month)\b(?:\s+on\s+the\s+\d{1,2}(?:st|nd|rd|th)?)?/gi, " ")
    .replace(/\b(?:every|each|on)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b|\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s\b/gi, " ")
    .replace(/\b(?:daily|weekly|monthly)\b/gi, " ")
    .replace(/\b(?:tomorrow|today|tonight|this (?:morning|afternoon|evening))\b|\b(?:on|this|next|by)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|\b(?:at\s+)?(?:the\s+)?end of (?:the |this )?month\b|\bon\s+the\s+\d{1,2}(?:st|nd|rd|th)\b/gi, " ")
    .replace(new RegExp(`\\bon\\s+(?:the\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS.join("|")})[a-z]*|(?:${MONTHS.join("|")})[a-z]*\\s+\\d{1,2}(?:st|nd|rd|th)?)\\b`, "gi"), " ")
    .replace(/\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:at\s+)?(?:noon|midday)\b|\bin\s+the\s+(?:morning|evening)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.-]+|[\s,.-]+$/g, "")
    .replace(/^to\s+/i, "");
  if ((!asked && !SEND.test(request)) || request.length < 4 || request.length > MAX_REQUEST_LENGTH) return null;
  return { request: request.charAt(0).toUpperCase() + request.slice(1), schedule: { ...repeat, ...time } };
}

/** The next time on or after `after` (exclusive of the exact same minute already passed). */
export function nextAt(s: ReminderSchedule, after: Date): Date {
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, s.hour, s.minute));
  // Once: its own date and time, even if that has passed (the server sends it at once, or refuses it).
  if (s.kind === "once") return new Date(`${s.on}T${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}:00Z`);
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
  if (s.kind === "once") {
    const d = new Date(`${s.on}T00:00:00Z`);
    const label = `${(en ? EN_DAYS : TW_DAYS)[d.getUTCDay()]} ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
    return en ? `on ${label} at ${time}` : `${label} ${time}`;
  }
  if (s.kind === "daily") return en ? `every day at ${time}` : `da biara ${time}`;
  if (s.kind === "weekly") return en ? `every ${EN_DAYS[s.day!]} at ${time}` : `${TW_DAYS[s.day!]} biara ${time}`;
  return en ? `on the ${ordinal(s.day!)} of every month at ${time}` : `bosome biara da ${s.day} ${time}`;
}
