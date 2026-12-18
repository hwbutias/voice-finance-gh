/**
 * Spoken alerts (PRD: voice is primary): new notices read aloud with this phone's own voice,
 * while the app is open. Off until the user turns them on. Free: no speech service is called.
 *
 * - Only a voice for the app's language is used: Twi is never read with an English voice
 *   (most phones have no Twi voice, so in Twi alerts are shown, not read).
 * - With balances hidden, amounts are never read (the same text as the lock-screen alerts).
 * - Nothing is read while the assistant is open, so it doesn't talk over a conversation.
 */

import type { Language } from "../i18n";
import type { Notice } from "./store";
import { noticeText } from "./text";

const KEY = "spokenAlerts";
const MAX_READ = 2;

export const spokenAlertsOn = () => typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "on";

export function setSpokenAlerts(on: boolean): void {
  if (on) localStorage.setItem(KEY, "on");
  else localStorage.removeItem(KEY);
}

/** What is said for these new notices, oldest first: up to two in full, then how many more. */
export function spokenText(items: readonly Notice[], en: boolean, hideAmounts: boolean): string {
  const read = items.slice(0, MAX_READ).map((n) => {
    const text = noticeText(n, en, hideAmounts);
    return `${text.title}. ${text.body}`;
  });
  const more = items.length - read.length;
  if (more > 0) read.push(en ? `And ${more} more.` : `Ne ${more} bio.`);
  return read.join(" ");
}

/**
 * Remembers which notices were already seen, so only new ones are read. The first call only
 * remembers (nothing is read for what was there when the app opened).
 * `say` returns false when this phone has no voice for the language (then nothing is read).
 */
export function spokenAlerter(say: (text: string, language: Language) => boolean) {
  let seen: Set<string> | null = null;
  return (items: readonly Notice[], language: Language, hideAmounts: boolean, enabled: boolean): number => {
    const first = seen === null;
    seen ??= new Set();
    const fresh: Notice[] = [];
    for (const n of [...items].reverse()) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      if (!first && enabled && !n.read && !n.demo) fresh.push(n);
    }
    if (fresh.length === 0) return 0;
    return say(spokenText(fresh, language === "en", hideAmounts), language) ? fresh.length : 0;
  };
}
