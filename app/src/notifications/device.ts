/**
 * Optional alerts on this device, through the browser's own notifications.
 * Off until the user turns them on (and the browser asks permission). When
 * balances are hidden, alerts never show amounts: they can appear on a lock screen.
 * A native app would use push notifications instead (provider not chosen).
 */

import type { Notice } from "./store";
import { noticeText } from "./text";

const KEY = "deviceAlerts";

export const deviceAlertsSupported = () => typeof window !== "undefined" && "Notification" in window;

export const deviceAlertsOn = () =>
  deviceAlertsSupported() && Notification.permission === "granted" && localStorage.getItem(KEY) === "on";

/** Ask the browser, then remember the choice. Returns whether alerts are now on. */
export async function turnOnDeviceAlerts(): Promise<boolean> {
  if (!deviceAlertsSupported()) return false;
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return false;
  localStorage.setItem(KEY, "on");
  return true;
}

export function turnOffDeviceAlerts(): void {
  localStorage.removeItem(KEY);
}

/**
 * Remembers which notices were already seen, so only new ones alert. The
 * first call only remembers (nothing alerts for what was there at start).
 */
export function deviceAlerter(show: (title: string, body: string, tag: string) => void = (title, body, tag) => void new Notification(title, { body, tag })) {
  let seen: Set<string> | null = null;
  /** `enabled` false: only remember what was seen (nothing alerts later for it either). */
  return (items: readonly Notice[], en: boolean, hideAmounts: boolean, enabled: boolean): number => {
    const first = seen === null;
    seen ??= new Set();
    let shown = 0;
    for (const n of [...items].reverse()) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      if (first || !enabled || n.read || n.demo) continue;
      const text = noticeText(n, en, hideAmounts);
      show(text.title, text.body, n.id);
      shown++;
    }
    return shown;
  };
}
